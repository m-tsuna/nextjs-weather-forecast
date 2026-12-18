// OpenWeatherMap を呼ぶ処理（サーバーでだけ動く）。
// 鍵はここでだけ使い、エラーの文・ログには鍵や URL を出さない。
import "server-only";
import {
  API_KEY_ENV_NAME,
  CACHE_SECONDS,
  GEOCODE_LIMIT,
  OPENWEATHER_BASE_URL,
  UPSTREAM_TIMEOUT_MS,
} from "./config";
import { summarize, type OwmCurrent, type OwmForecast, type WeatherSummary } from "./forecast";

// 画面に出す「何が起きたか → どうすればよいか」付きのエラー
export class AppError extends Error {
  constructor(
    public status: number, // 画面（ブラウザ）に返す HTTP の番号
    message: string, // 何が起きたか
    public hint: string, // どうすればよいか
  ) {
    super(message);
  }
}

// 都市の候補（画面に返す形）
export type Place = { name: string; region: string; lat: number; lon: number };

// ===== とっておく仕組み（同じ問い合わせを10分間使い回す） =====
// Vercel では、サーバーが何台かに分かれたり眠ったりするので、ここは「当たればもうけ」。
// 主な使い回しは、返事に付ける Cache-Control（Vercel の CDN）で行う。
const cache = new Map<string, { expires: number; data: unknown }>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.data as T;
  const data = await load();
  cache.set(key, { expires: Date.now() + CACHE_SECONDS * 1000, data });
  if (cache.size > 500) cache.delete(cache.keys().next().value!); // 増えすぎたら古いものから消す
  return data;
}

// ===== OpenWeatherMap を1回呼ぶ =====
async function callOwm<T>(path: string, params: Record<string, string>): Promise<T> {
  const key = process.env[API_KEY_ENV_NAME]?.trim();
  if (!key) {
    throw new AppError(
      500,
      "天気を取得できません（サーバーに API キーが設定されていません）",
      `管理者の方は、.env.local か Vercel の環境変数に ${API_KEY_ENV_NAME} を入れてください`,
    );
  }

  const url = new URL(path, OPENWEATHER_BASE_URL);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("appid", key);

  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  } catch (error) {
    // 通信できない・時間切れ。URL（鍵入り）は出さず、種類の名前だけ記録する
    console.error(`OpenWeatherMap に接続できません: ${(error as Error).name}`);
    throw new AppError(
      504,
      "天気のサービスにつながりませんでした",
      "少し待ってから「もう一度」を押してください",
    );
  }

  if (res.status === 401) {
    throw new AppError(
      502,
      "API キーが使えません（正しくないか、まだ有効になっていません）",
      "登録したばかりなら、最大2時間ほど待ってからもう一度試してください。続くときは管理者が鍵を確かめてください",
    );
  }
  if (res.status === 429) {
    throw new AppError(
      503,
      "天気のサービスが混み合っています（使える回数の上限）",
      "1分ほど待ってから、もう一度試してください",
    );
  }
  if (!res.ok) {
    console.error(`OpenWeatherMap がエラーを返しました: HTTP ${res.status} (${path})`);
    throw new AppError(
      502,
      `天気のサービスがエラーを返しました（HTTP ${res.status}）`,
      "少し待ってから「もう一度」を押してください",
    );
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new AppError(502, "天気のサービスの返事を読めませんでした", "少し待ってから「もう一度」を押してください");
  }
}

// ===== 使う機能 =====

// Geocoding API の返事の1件
type OwmPlace = {
  name: string;
  local_names?: Record<string, string>;
  lat: number;
  lon: number;
  country?: string;
  state?: string;
};

// 返事の1件を、画面で使う形（日本語の名前・地域）にする。
// 日本の地名には都道府県（state）が付いてこないので、同じ名前を見分けられるよう、
// 候補の一覧では位置（北緯・東経）を添える（withPosition）
function toPlace(p: OwmPlace, withPosition = false): Place {
  const country = p.country === "JP" ? "日本" : p.country;
  const position = withPosition && !p.state ? `北緯${p.lat.toFixed(2)}・東経${p.lon.toFixed(2)}` : "";
  return {
    name: p.local_names?.ja ?? p.name,
    region: [p.state, country, position].filter(Boolean).join("・"),
    lat: p.lat,
    lon: p.lon,
  };
}

// 漢字・かなを含み、「市」「町」などで終わっていない名前か（例：札幌 → true、札幌市 → false）
const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;
// 「都」「府」「県」は区切りに入れない（「京都」が「都」で終わるため。「東京都市」で探しても害はない）
const PLACE_SUFFIX = /[市町村区]$/;

// 都市名 → 候補（最大5件）。
// 本物の OpenWeatherMap は「札幌」では0件・「札幌市」なら1件のように、「市」が要ることがある。
// そこで「市」が付いていない日本語の名前は「〇〇市」でも同時に探し、日本の候補・名前がぴったりの候補を先に並べる
export function geocode(query: string): Promise<Place[]> {
  return cached(`geo:${query}`, async () => {
    const queries = [query];
    if (JAPANESE.test(query) && !PLACE_SUFFIX.test(query)) queries.unshift(`${query}市`);
    const lists = await Promise.all(
      queries.map((q) => callOwm<OwmPlace[]>("/geo/1.0/direct", { q, limit: String(GEOCODE_LIMIT) })),
    );

    // 並べる順：①日本 ②名前が「〇〇市・〇〇都・〇〇府」とぴったり → 入力とぴったり → そのほか。同じなら元の順
    // （「東京」で小さな「東京」という地名より「東京都」、「横浜」で「横浜」という町より「横浜市」を上にする）
    const big = [`${query}市`, `${query}都`, `${query}府`];
    const score = (p: OwmPlace) => {
      const name = p.local_names?.ja ?? p.name;
      return (p.country === "JP" ? 0 : 3) + (big.includes(name) ? 0 : name === query ? 1 : 2);
    };
    const all = lists.flat().map((p, i) => ({ p, i }));
    all.sort((a, b) => score(a.p) - score(b.p) || a.i - b.i);

    // 同じ場所（小数2桁が同じ）が重なっていたら1つにする
    const seen = new Set<string>();
    return all
      .map(({ p }) => toPlace(p, true))
      .filter((p) => {
        const k = `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, GEOCODE_LIMIT);
  });
}

// 緯度・経度 → 地名（現在地のときに使う）。見つからなければ null
export function reverseGeocode(lat: number, lon: number): Promise<Place | null> {
  return cached(`rev:${lat},${lon}`, async () => {
    const list = await callOwm<OwmPlace[]>("/geo/1.0/reverse", {
      lat: String(lat),
      lon: String(lon),
      limit: "1",
    });
    return list[0] ? toPlace(list[0]) : null;
  });
}

// 緯度・経度 → 今の天気と日ごとの予報（2つの API を同時に呼ぶ）
export function getWeather(lat: number, lon: number): Promise<WeatherSummary> {
  return cached(`wx:${lat},${lon}`, async () => {
    const params = { lat: String(lat), lon: String(lon), units: "metric", lang: "ja" };
    const [current, forecast] = await Promise.all([
      callOwm<OwmCurrent>("/data/2.5/weather", params),
      callOwm<OwmForecast>("/data/2.5/forecast", params),
    ]);
    try {
      return summarize(current, forecast);
    } catch (error) {
      console.error(`予報をまとめられません: ${(error as Error).message}`);
      throw new AppError(502, "天気のサービスの返事が想定と違う形でした", "少し待ってから「もう一度」を押してください");
    }
  });
}

// エラーを画面に返す形（JSON）にする。想定外のエラーも利用者向けの文にそろえる
export function errorResponse(error: unknown): Response {
  const e =
    error instanceof AppError
      ? error
      : new AppError(500, "サーバーで予期しないエラーが起きました", "少し待ってから「もう一度」を押してください");
  if (!(error instanceof AppError)) console.error("予期しないエラー:", (error as Error)?.name);
  return Response.json(
    { error: { message: e.message, hint: e.hint } },
    { status: e.status, headers: { "Cache-Control": "no-store" } },
  );
}

// うまくいった返事に付ける「10分とっておいてよい」の印（Vercel の CDN が使い回す）
export const CACHE_HEADERS = {
  "Cache-Control": `public, max-age=0, s-maxage=${CACHE_SECONDS}, stale-while-revalidate=60`,
};
