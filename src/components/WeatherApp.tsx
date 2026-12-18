// 天気予報アプリの画面の本体。
// 流れ：都市を探す／現在地 → 自分のサーバーの /api/weather を呼ぶ → 今の天気・カレンダー・選んだ日の予報を出す。
// 鍵はサーバーにだけあり、この画面（ブラウザ）からは OpenWeatherMap を直接呼ばない。
"use client";

import { useEffect, useRef, useState } from "react";
import Calendar, { formatDate } from "./Calendar";
import { DEFAULT_PLACE, GEOLOCATION_TIMEOUT_MS, LIGHT_RAIN_POP, MAX_QUERY_LENGTH, RAIN_POP_THRESHOLD } from "@/lib/config";
import { isSnowSlot, rainSummary, weatherEmoji, type DayForecast, type HourForecast, type WeatherSummary } from "@/lib/forecast";
import type { Place } from "@/lib/openweather";
import { loadSavedPlace, savePlace } from "@/lib/lastPlace";

// サーバーの /api/weather の返事
type WeatherData = WeatherSummary & { place: Place };
// 画面に出すエラー（何が起きたか → どうすればよいか）
type Problem = { message: string; hint: string };
// 天気を頼む場所。name が無いときはサーバーが地名を調べる（現在地）。
// here は現在地で見た場所か、fromMemory は覚えておいた場所から出したか
type Target = { lat: number; lon: number; name?: string; region?: string; here?: boolean; fromMemory?: boolean };
// 覚えておいた場所から出したときの添え書きの種類
type Remembered = "place" | "here" | null;

const OFFLINE: Problem = {
  message: "インターネットにつながっていません",
  hint: "接続を確かめてから「もう一度」を押してください",
};

// サーバーの窓口を呼び、エラーなら Problem を投げる
async function getJson<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw OFFLINE;
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    throw (body?.error as Problem) ?? {
      message: `サーバーがエラーを返しました（HTTP ${res.status}）`,
      hint: "少し待ってから「もう一度」を押してください",
    };
  }
  return body as T;
}

const round = (n: number) => `${Math.round(n)}℃`;

export default function WeatherApp() {
  const [data, setData] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [selected, setSelected] = useState("");
  const [remembered, setRemembered] = useState<Remembered>(null);
  // 「もう一度」で頼み直す場所（画面には出さないので ref に置く）
  const lastTarget = useRef<Target>(DEFAULT_PLACE);

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<Place[]>([]);
  const [searchProblem, setSearchProblem] = useState<Problem | null>(null);
  const [locating, setLocating] = useState(false);

  // 続けて押したとき、古い返事で新しい表示を上書きしないための通し番号
  const requestNo = useRef(0);

  // 天気を取りに行き、届いたら表示を入れ替える。
  // 届いた返事が一番新しい頼みの分のときだけ、画面に反映する
  function fetchWeather(target: Target) {
    const no = ++requestNo.current;
    const params = new URLSearchParams({ lat: String(target.lat), lon: String(target.lon) });
    if (target.name) params.set("name", target.name);
    if (target.region) params.set("region", target.region);
    getJson<WeatherData>(`/api/weather?${params}`)
      .then((result) => {
        if (no !== requestNo.current) return;
        setData(result);
        setSelected(result.today); // 都市を変えたら今日に戻す
        setProblem(null);
        setLoading(false);
        setRemembered(target.fromMemory ? (target.here ? "here" : "place") : null);
        // 天気を出せた場所だけを覚える（エラーの場所は覚えない）
        savePlace({ ...result.place, here: Boolean(target.here) });
      })
      .catch((e: Problem) => {
        if (no !== requestNo.current) return;
        setProblem(e);
        setLoading(false);
      });
  }

  // 読み込み中の表示にしてから取りに行く（ボタンを押したとき）
  function load(target: Target) {
    lastTarget.current = target;
    setLoading(true);
    setProblem(null);
    fetchWeather(target);
  }

  // 最初に開いたとき、最後に見た場所（覚えていなければ東京）の天気を出す（最初から「読み込み中」の状態で始まる）
  useEffect(() => {
    const saved = loadSavedPlace();
    const target: Target = saved ? { ...saved, fromMemory: true } : DEFAULT_PLACE;
    lastTarget.current = target;
    fetchWeather(target);
  }, []);

  // 都市名で探す
  async function search(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q || searching) return;
    setSearching(true);
    setSearchProblem(null);
    setCandidates([]);
    try {
      const { places } = await getJson<{ places: Place[] }>(`/api/geocode?q=${encodeURIComponent(q)}`);
      if (places.length === 0) {
        setSearchProblem({
          message: `「${q}」が見つかりませんでした`,
          hint: "市や町の名前（例：札幌、那覇）で入れてみてください",
        });
      } else if (places.length === 1) {
        load(places[0]);
      } else {
        setCandidates(places);
      }
    } catch (err) {
      setSearchProblem(err as Problem);
    } finally {
      setSearching(false);
    }
  }

  // 候補から選ぶ
  function choose(place: Place) {
    setCandidates([]);
    load(place);
  }

  // 現在地の天気（ブラウザに場所を聞く。最初の1回は許可の確認が出る）
  function locateMe() {
    setSearchProblem(null);
    setCandidates([]);
    if (!("geolocation" in navigator)) {
      setSearchProblem({
        message: "このブラウザでは現在地を調べられません",
        hint: "都市名で探してください",
      });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        load({ lat: pos.coords.latitude, lon: pos.coords.longitude, here: true });
      },
      (err) => {
        setLocating(false);
        setSearchProblem(
          err.code === err.PERMISSION_DENIED
            ? {
                message: "位置情報の利用が許可されていません",
                hint: "アドレス欄の左のマークから位置情報を許可するか、都市名で探してください",
              }
            : {
                message: "現在地が分かりませんでした",
                hint: "少し待ってからもう一度押すか、都市名で探してください",
              },
        );
      },
      { timeout: GEOLOCATION_TIMEOUT_MS, maximumAge: 10 * 60 * 1000 },
    );
  }

  const day = data?.days.find((d) => d.date === selected);
  // 今の天気の枠に出す一言は、予報のコマがある最初の日の分（ふつうは今日。21時を過ぎて今日のコマが
  // 残っていなければ明日。夜に翌朝の天気を見る人のため）
  const upcoming = data?.days.find((d) => d.hours?.length > 0);

  // カレンダーで日付を選ぶ。スマホで予報が画面の外（下）にあるときは、そこまで送る
  const dayRef = useRef<HTMLElement>(null);
  function selectDate(date: string) {
    setSelected(date);
    requestAnimationFrame(() => {
      const box = dayRef.current?.getBoundingClientRect();
      if (box && box.bottom > window.innerHeight) {
        dayRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      }
    });
  }

  return (
    <div className="space-y-5">
      {/* ===== 場所を選ぶ ===== */}
      <section className="space-y-3 md:max-w-xl">
        <form onSubmit={search} className="flex gap-2">
          <label htmlFor="city" className="sr-only">
            都市名
          </label>
          <input
            id="city"
            type="search"
            value={query}
            maxLength={MAX_QUERY_LENGTH}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="都市名（例：札幌）"
            enterKeyHint="search"
            className="min-h-12 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-4 text-base"
          />
          <button
            type="submit"
            disabled={!query.trim() || searching}
            className="min-h-12 rounded-xl bg-blue-700 px-5 text-base font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            {searching ? "探し中…" : "探す"}
          </button>
        </form>
        <button
          type="button"
          onClick={locateMe}
          disabled={locating}
          className="min-h-11 rounded-xl border border-blue-700 bg-white px-4 text-base font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-60"
        >
          {locating ? "現在地を調べています…" : "📍 現在地の天気"}
        </button>

        {searchProblem && <ProblemBox problem={searchProblem} />}

        {candidates.length > 0 && (
          <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
            <p className="mb-2 text-base font-semibold">どれですか？</p>
            <ul className="space-y-2">
              {candidates.map((p) => (
                <li key={`${p.lat},${p.lon}`}>
                  <button
                    type="button"
                    onClick={() => choose(p)}
                    className="min-h-11 w-full rounded-lg bg-slate-50 px-3 text-left text-base hover:bg-blue-50"
                  >
                    <span className="block py-1">
                      {p.name}
                      <span className="block text-sm text-slate-600">{p.region || "地域不明"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* ===== 読み込み中・エラー ===== */}
      {loading && (
        <p className="flex items-center gap-2 text-base text-slate-700" role="status">
          <span
            aria-hidden="true"
            className="inline-block size-5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700"
          />
          天気を読み込み中…
        </p>
      )}
      {problem && !loading && (
        <div className="space-y-2">
          <ProblemBox problem={problem} />
          <button
            type="button"
            onClick={() => load(lastTarget.current)}
            className="min-h-11 rounded-xl bg-slate-800 px-5 text-base font-bold text-white hover:bg-slate-900"
          >
            もう一度
          </button>
        </div>
      )}

      {/* ===== 天気 ===== */}
      {data && (
        <div className={`space-y-5 transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200" aria-labelledby="place-name">
            <h2 id="place-name" className="text-xl font-bold">
              {data.place.name}
              {data.place.region && (
                <span className="ml-2 text-sm font-normal text-slate-600">（{data.place.region}）</span>
              )}
            </h2>
            {remembered && (
              <p id="remembered" className="mt-1 text-sm text-slate-700">
                <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                  {remembered === "here" ? "前回の現在地" : "前回見た場所"}
                </span>
                {remembered === "here" && (
                  <span className="mt-1 block">いまいる場所が違えば「📍 現在地の天気」を押してください</span>
                )}
              </p>
            )}
            <p className="mt-1 text-sm text-slate-600">今の天気（{data.current.observedTime} 時点）</p>
            <div className="mt-3 flex items-center gap-4" id="current">
              <span className="text-5xl" aria-hidden="true">
                {weatherEmoji(data.current.icon)}
              </span>
              <div>
                <p className="text-4xl font-bold">{round(data.current.temp)}</p>
                <p className="text-lg">{data.current.description}</p>
              </div>
            </div>
            {/* 今日の予報はこれから先のコマだけなので「これから：」とする（いまの天気は上のマークで分かる） */}
            {upcoming && (
              <RainLine id="today-rain" day={upcoming} prefix={upcoming.date === data.today ? "これから：" : "明日："} />
            )}
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              <Stat label="湿度" value={`${data.current.humidity}%`} />
              <Stat
                label="降水確率"
                value={data.current.pop === null ? "—" : `${data.current.pop}%`}
                note="これから3時間"
              />
              <Stat label="体感" value={round(data.current.feelsLike)} />
            </dl>
          </section>

          {/* PC など横に広い画面では、カレンダーの右隣に選んだ日の予報を並べる（下で切り替わると気付きにくいため） */}
          <div className="grid gap-5 md:grid-cols-2 md:items-start">
            <Calendar
              key={`${data.place.lat},${data.place.lon},${data.today}`}
              availableDates={data.days.map((d) => d.date)}
              today={data.today}
              selected={selected}
              onSelect={selectDate}
            />

            {day && (
              <section
                // 日付が変わるたびに作り直し、枠を一瞬光らせる（切り替わったことに気付けるように）
                key={day.date}
                ref={dayRef}
                id="day-forecast"
                className="flash rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
                aria-live="polite"
              >
                <h2 className="text-xl font-bold">
                  {formatDate(day.date)}
                  {day.date === data.today ? "（今日）" : ""}の予報
                </h2>
                <RainLine id="rain-summary" day={day} />
                <div className="mt-3 flex items-center gap-4">
                  <span className="text-5xl" aria-hidden="true">
                    {weatherEmoji(day.icon)}
                  </span>
                  <div>
                    <p className="text-lg">{day.description}</p>
                    <p className="text-2xl font-bold">
                      <span className="text-red-700">最高 {round(day.max)}</span>
                      <span className="mx-1 text-slate-400">/</span>
                      <span className="text-blue-700">最低 {round(day.min)}</span>
                    </p>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-2 text-center">
                  <Stat label="湿度" value={`${day.humidity}%`} note="平均" />
                  <Stat label="降水確率" value={`${day.pop}%`} note="その日の最大" />
                </dl>
                {/* 公開した直後は、とっておいた古い形の返事（hours が無い）が届くことがあるので、無ければ表を出さない */}
                {day.hours?.length > 0 && <HourTable hours={day.hours} />}
                <p className="mt-3 text-sm text-slate-600">
                  予報のある時間：{day.firstHour}時〜{day.lastHour}時（3時間ごとの予報から計算）
                </p>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// 雨の時間の一言（大事なことなので、枠の一番上に大きめの字で出す）。
// 種類ごとに色も変えるが、☂・🌂・☀ のマークと文でも分かる
function RainLine({ id, day, prefix = "" }: { id: string; day: DayForecast; prefix?: string }) {
  // 古い形の返事（hours が無い）では、雨の時間が分からないので出さない（「心配なし」と誤って出さない）
  if (!day.hours?.length) return null;
  const rain = rainSummary(day.hours, RAIN_POP_THRESHOLD, LIGHT_RAIN_POP);
  const color = {
    rain: "bg-blue-100 text-blue-900",
    light: "bg-slate-100 text-slate-800",
    none: "bg-amber-50 text-amber-900",
  }[rain.level];
  return (
    <p id={id} data-level={rain.level} className={`mt-3 rounded-xl px-3 py-2 text-lg font-bold ${color}`}>
      {prefix}
      {rain.text}
    </p>
  );
}

// 3時間ごとの予報の表。降水確率が高い時間は、色だけでなく ☂（雪なら ❄）と太字でも分かるようにする
function HourTable({ hours }: { hours: HourForecast[] }) {
  return (
    <table id="hourly" className="mt-4 w-full table-fixed border-collapse text-center text-base">
      <caption className="mb-1 text-left text-base font-semibold">
        3時間ごとの予報
        <span className="block text-sm font-normal text-slate-600">各行はその時刻から3時間の予報（例：15時＝15〜18時ごろ）</span>
      </caption>
      <thead>
        <tr className="text-sm text-slate-600">
          <th scope="col" className="w-[18%] py-1 font-normal">時刻</th>
          <th scope="col" className="w-[24%] py-1 font-normal">天気</th>
          <th scope="col" className="w-[18%] py-1 font-normal">気温</th>
          <th scope="col" className="w-[22%] py-1 font-normal">降水確率</th>
          <th scope="col" className="w-[18%] py-1 font-normal">雨量</th>
        </tr>
      </thead>
      <tbody>
        {hours.map((h) => {
          const rainy = h.pop >= RAIN_POP_THRESHOLD;
          return (
            <tr
              key={h.hour}
              data-rainy={rainy ? "true" : undefined}
              className={`border-t border-slate-200 ${rainy ? "bg-blue-50 font-bold text-blue-900" : ""}`}
            >
              <th scope="row" className="py-2 font-semibold">{h.hour}時</th>
              <td className="py-2">
                <span aria-hidden="true">{weatherEmoji(h.icon)}</span>
                <span className="block text-sm leading-tight">{h.description}</span>
              </td>
              <td className="py-2">{Math.round(h.temp)}℃</td>
              <td className="py-2">
                {rainy &&
                  (isSnowSlot(h) ? <span aria-label="雪のおそれ">❄</span> : <span aria-label="雨のおそれ">☂</span>)}
                {h.pop}%
              </td>
              <td className="py-2">{h.precip === null ? "—" : `${h.precip}mm`}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// 数字1つの箱（湿度・降水確率など）
function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-2 py-3">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="text-2xl font-bold">{value}</dd>
      {note && <dd className="text-sm text-slate-600">{note}</dd>}
    </div>
  );
}

// エラーの箱。色だけでなく ⚠️ と文で伝える
function ProblemBox({ problem }: { problem: Problem }) {
  return (
    <div role="alert" className="rounded-xl border-2 border-red-600 bg-red-50 p-3 text-base">
      <p className="font-bold text-red-800">⚠️ {problem.message}</p>
      <p className="mt-1 text-slate-800">→ {problem.hint}</p>
    </div>
  );
}
