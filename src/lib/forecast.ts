// OpenWeatherMap の返事を、画面で使いやすい形にまとめる計算だけを集めたファイル。
// 通信はしないので、テスト（tests/forecast.test.ts）で答えの分かるデータを入れて確かめられる。

// ===== OpenWeatherMap から届く返事の形（使う所だけ） =====

// 天気の種類。icon は "01d" のような記号（01=晴れ、d=昼 / n=夜）
export type OwmWeather = { id: number; description: string; icon: string };

// 今の天気（/data/2.5/weather）
export type OwmCurrent = {
  dt: number; // 観測した時刻（1970年からの秒）
  timezone: number; // 世界標準時との差（秒）。日本は 32400（9時間）
  main: { temp: number; feels_like: number; humidity: number };
  weather: OwmWeather[];
};

// 3時間ごとの予報の1コマ（/data/2.5/forecast の list の中身）
export type OwmSlot = {
  dt: number;
  main: { temp: number; humidity: number };
  weather: OwmWeather[];
  pop: number; // 降水確率（0〜1）
  // 3時間の雨・雪の量（mm）。降らない時間は項目ごと無い。
  // 説明書は「直前3時間」と書くが、本物の5都市・124コマでは、量はいつも雨のマークと同じコマに付いていた
  // （2026-12-18 に確かめた）。そのため、そのコマの天気・降水確率と同じ行に出す
  rain?: { "3h"?: number };
  snow?: { "3h"?: number };
};

// 5日分の予報（/data/2.5/forecast）
export type OwmForecast = {
  list: OwmSlot[];
  city: { timezone: number };
};

// ===== 画面に渡す形 =====

export type CurrentWeather = {
  temp: number; // 気温（℃）
  feelsLike: number; // 体感温度（℃）
  humidity: number; // 湿度（%）
  description: string; // 天気の言葉（例：晴天）
  icon: string; // 天気の記号（例：01d）
  pop: number | null; // これから3時間の降水確率（%）。予報が無ければ null
  observedTime: string; // 観測した時刻（例：14:30）
};

// 3時間ごとの1コマ（選んだ日の表に出す）
export type HourForecast = {
  hour: number; // その都市の時（0〜21）。このコマは hour 時〜hour+3 時を表す
  temp: number; // 気温（℃）
  pop: number; // 降水確率（%）
  precip: number | null; // 雨と雪の量の合計（mm/3時間）。降らないときは null
  description: string;
  icon: string;
};

export type DayForecast = {
  date: string; // その都市の日付（例：2026-12-20）
  max: number; // 最高気温（℃）
  min: number; // 最低気温（℃）
  humidity: number; // 湿度の平均（%）
  pop: number; // 降水確率の一番高い値（%）
  description: string; // 代表の天気（その日で一番多い天気）
  icon: string;
  firstHour: number; // 予報のある最初の時（0〜21）
  lastHour: number; // 予報のある最後の時（0〜21）
  hours: HourForecast[]; // 3時間ごとの予報（時の早い順）
};

export type WeatherSummary = {
  today: string; // その都市の今日の日付
  current: CurrentWeather;
  days: DayForecast[];
};

// ===== 計算 =====

// 1970年からの秒と時差から、その都市の「日付」と「時」を出す。
// サーバー（Vercel）は世界標準時で動くので、時差を足してから UTC として読む。
export function toLocal(dt: number, timezone: number): { date: string; hour: number; minute: number } {
  const d = new Date((dt + timezone) * 1000);
  const date = d.toISOString().slice(0, 10);
  return { date, hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

// 3時間ごとの予報を、その都市の日付ごとにまとめる
export function groupByDay(forecast: OwmForecast): DayForecast[] {
  const tz = forecast.city.timezone;
  const groups = new Map<string, { slot: OwmSlot; hour: number }[]>();
  for (const slot of forecast.list) {
    const { date, hour } = toLocal(slot.dt, tz);
    const list = groups.get(date) ?? [];
    list.push({ slot, hour });
    groups.set(date, list);
  }

  const days: DayForecast[] = [];
  for (const [date, items] of groups) {
    const temps = items.map((i) => i.slot.main.temp);
    const humidities = items.map((i) => i.slot.main.humidity);
    // 代表の天気：その日で一番多い天気（記号の数字2桁＝晴れ・曇り・雨などの種類で数える）。
    // 数が同じなら、お昼（12時）に近いコマのほう。お昼の1コマだけ雨、のような日に「小雨」と出ないようにする
    const kind = (i: { slot: OwmSlot }) => i.slot.weather[0]?.icon.slice(0, 2) ?? "";
    const counts = new Map<string, number>();
    for (const i of items) counts.set(kind(i), (counts.get(kind(i)) ?? 0) + 1);
    const most = Math.max(...counts.values());
    const noon = items
      .filter((i) => counts.get(kind(i)) === most)
      .reduce((best, i) => (Math.abs(i.hour - 12) < Math.abs(best.hour - 12) ? i : best));
    const weather = noon.slot.weather[0];
    days.push({
      date,
      max: Math.max(...temps),
      min: Math.min(...temps),
      humidity: Math.round(humidities.reduce((a, b) => a + b, 0) / humidities.length),
      pop: Math.round(Math.max(...items.map((i) => i.slot.pop)) * 100),
      description: weather?.description ?? "不明",
      icon: weather?.icon ?? "",
      firstHour: items[0].hour,
      lastHour: items[items.length - 1].hour,
      hours: items.map(({ slot, hour }) => toHour(slot, hour)),
    });
  }
  return days.sort((a, b) => a.date.localeCompare(b.date));
}

// 3時間ごとの1コマを、表に出す形にする。雨と雪の量は足して、小数1桁にそろえる。
// 0.04mm のようなごく少ない量は、降っているのに「0mm」と見えないよう 0.1mm にする
export function toHour(slot: OwmSlot, hour: number): HourForecast {
  const amount = (slot.rain?.["3h"] ?? 0) + (slot.snow?.["3h"] ?? 0);
  return {
    hour,
    temp: slot.main.temp,
    pop: Math.round(slot.pop * 100),
    precip: amount > 0 ? Math.max(0.1, Math.round(amount * 10) / 10) : null,
    description: slot.weather[0]?.description ?? "不明",
    icon: slot.weather[0]?.icon ?? "",
  };
}

// 雨の時間の一言（F9）。level は見た目（色）を変えるための種類
export type RainSummary = { level: "rain" | "light" | "none"; text: string; max: number };

// 雲のマークのコマを「雪」とみなす気温（℃）。雪の季節でも、天気のマークは雲で降水確率だけ付くことがあるため
const SNOW_TEMP = 2;

// 1コマが雪か雨か（雨か雪かの決め方はここ1か所だけ）：
//   雪のマーク（13）→ 雪、雨のマーク（09 にわか雨・10 雨・11 雷雨）→ 雨、それ以外（雲など）→ 気温が2℃以下なら雪
function isSnowSlot(h: HourForecast): boolean {
  const code = h.icon.slice(0, 2);
  if (code === "13") return true;
  if (["09", "10", "11"].includes(code)) return false;
  return h.temp <= SNOW_TEMP;
}

// そのコマの終わりの時（3時間あと）。日をまたぐ分は 24時 で止める（22時のコマが「25時」にならないように）
const endOf = (hour: number) => Math.min(hour + 3, 24);

// いくつかのコマが雪か雨か：全部雪なら「雪」、全部雨なら「雨」、混ざれば「雨か雪」
function kindOf(slots: HourForecast[]): string {
  const snow = slots.filter(isSnowSlot).length;
  return snow === slots.length ? "雪" : snow === 0 ? "雨" : "雨か雪";
}

// 3時間ごとの予報から「☂ 15時〜21時ごろ 雨のおそれ（最大70%）」のような一言を作る。
//   threshold 以上の時間を「雨のおそれ」とし、続いている時間（3時間おき）は1つにまとめる。
//   15時のコマは 15時〜18時を表すので、終わりは「最後のコマ + 3時」（21時のコマなら 24時）。
//   雨か雪かは、まとまりごとに決める（全部が雪のマーク 13 なら雪、混ざれば「雨か雪」）。
//   threshold 以上が無ければ、light 以上があれば「少なめ」、無ければ「なし」。
//   「少なめ」「なし」の文も雨か雪かを書き分ける（札幌で小雪なのに「雨の心配」と出たため）。
//   見るのは、その文を決めたコマだけ：少なめ＝light 以上、なし＝降水確率が0より大きいコマ（無ければ全部）
//   今日の残りや5日目の朝だけのように予報が一部の時間しか無い日は、どの文にも
//   「（最大20%・15時〜24時の予報）」と見ている時間を書く（見ていない時間まで言わない）
export function rainSummary(hours: HourForecast[], threshold: number, light: number): RainSummary {
  const max = Math.max(0, ...hours.map((h) => h.pop));
  // 1日は8コマ。少ないときだけ見ている時間を書く（パリのように時差が3時間の倍数でない都市は
  // コマが 1時・4時…22時 になるので、「0時から始まるか」では決めない）
  const first = hours[0]?.hour ?? 0;
  const last = endOf(hours[hours.length - 1]?.hour ?? 21);
  const tail = `（最大${max}%${hours.length < 8 ? `・${first}時〜${last}時の予報` : ""}）`;
  const wet = hours.filter((h) => h.pop >= threshold);
  if (wet.length === 0) {
    const some = hours.filter((h) => h.pop > 0);
    const basis = max >= light ? hours.filter((h) => h.pop >= light) : some.length > 0 ? some : hours;
    const kind = basis.length > 0 ? kindOf(basis) : "雨";
    return max >= light
      ? { level: "light", text: `🌂 ${kind}の心配は少なめ${tail}`, max }
      : { level: "none", text: `☀ ${kind}の心配なし${tail}`, max };
  }
  // 続いている時間をまとめる（例：12・15・21時 → 12〜18時のまとまりと、21時のまとまり）
  const runs: { start: number; end: number; slots: HourForecast[] }[] = [];
  for (const h of wet) {
    let last = runs[runs.length - 1];
    if (!last || h.hour !== last.end) {
      last = { start: h.hour, end: h.hour, slots: [] };
      runs.push(last);
    }
    last.end = endOf(h.hour);
    last.slots.push(h);
  }
  const kinds = new Set(runs.map((r) => kindOf(r.slots)));
  const range = (r: { start: number; end: number }) => `${r.start}時〜${r.end}時ごろ`;
  if (kinds.size === 1) {
    const kind = kindOf(runs[0].slots);
    const times = runs.map(range).join("・");
    return { level: "rain", text: `${kind === "雪" ? "❄" : "☂"} ${times} ${kind}のおそれ${tail}`, max };
  }
  // まとまりごとに種類が違うときは、それぞれに書く
  const times = runs.map((r) => `${range(r)}（${kindOf(r.slots)}）`).join("・");
  return { level: "rain", text: `☂ ${times}のおそれ${tail}`, max };
}

// 今の天気と5日分の予報を、画面に渡す1つの形にまとめる
export function summarize(current: OwmCurrent, forecast: OwmForecast): WeatherSummary {
  const now = toLocal(current.dt, current.timezone);
  const weather = current.weather[0];
  const next = forecast.list[0];
  return {
    today: now.date,
    current: {
      temp: current.main.temp,
      feelsLike: current.main.feels_like,
      humidity: current.main.humidity,
      description: weather?.description ?? "不明",
      icon: weather?.icon ?? "",
      pop: next ? Math.round(next.pop * 100) : null,
      observedTime: `${now.hour}:${String(now.minute).padStart(2, "0")}`,
    },
    // 昨日の分が混ざっていたら外す（時差のある都市で起きうる）
    days: groupByDay(forecast).filter((d) => d.date >= now.date),
  };
}

// 天気の記号（01d など）を絵文字にする。画像を外から読み込まずに済む
export function weatherEmoji(icon: string): string {
  const code = icon.slice(0, 2);
  const night = icon.endsWith("n");
  const table: Record<string, string> = {
    "01": night ? "🌙" : "☀️",
    "02": night ? "☁️" : "🌤️",
    "03": "☁️",
    "04": "☁️",
    "09": "🌧️",
    "10": "🌦️",
    "11": "⛈️",
    "13": "❄️",
    "50": "🌫️",
  };
  return table[code] ?? "❔";
}
