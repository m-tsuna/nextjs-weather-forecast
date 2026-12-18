// 緯度・経度から、今の天気と日ごとの予報を返すサーバーの窓口。
//   GET /api/weather?lat=35.69&lon=139.69            … 地名はサーバーが調べる（現在地）
//   GET /api/weather?lat=..&lon=..&name=..&region=.. … 地名は画面から受け取る（検索した都市）
import { AppError, CACHE_HEADERS, errorResponse, getWeather, reverseGeocode } from "@/lib/openweather";

// 数を読み、範囲の外や数でないものは null にする
function readNumber(value: string | null, min: number, max: number): number | null {
  if (value === null || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export async function GET(request: Request) {
  // URL を読むのは try の外で（geocode/route.ts と同じ理由）
  const params = new URL(request.url).searchParams;
  try {
    const latRaw = readNumber(params.get("lat"), -90, 90);
    const lonRaw = readNumber(params.get("lon"), -180, 180);
    if (latRaw === null || lonRaw === null) {
      throw new AppError(400, "場所の指定が正しくありません", "都市名で探し直してください");
    }
    // 小数2桁（約1km）にそろえ、近い場所の問い合わせをまとめて使い回せるようにする
    const lat = Math.round(latRaw * 100) / 100;
    const lon = Math.round(lonRaw * 100) / 100;

    let name = params.get("name")?.slice(0, 80) ?? "";
    let region = params.get("region")?.slice(0, 80) ?? "";
    if (!name) {
      const place = await reverseGeocode(lat, lon);
      name = place?.name ?? "現在地";
      region = place?.region ?? "";
    }

    const weather = await getWeather(lat, lon);
    return Response.json({ place: { name, region, lat, lon }, ...weather }, { headers: CACHE_HEADERS });
  } catch (error) {
    return errorResponse(error);
  }
}
