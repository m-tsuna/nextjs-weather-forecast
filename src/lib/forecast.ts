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
