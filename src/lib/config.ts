// アプリ全体の設定値をまとめたファイル。変えたいときはここだけ直す。

// OpenWeatherMap の住所（テストのときは、にせのサーバーに向けるため環境変数で差し替えられる）
export const OPENWEATHER_BASE_URL =
  process.env.OPENWEATHER_BASE_URL ?? "https://api.openweathermap.org";

// 鍵を入れる環境変数の名前（NEXT_PUBLIC_ を付けないので、ブラウザには送られない）
export const API_KEY_ENV_NAME = "OPENWEATHER_API_KEY";

// 同じ場所・同じ都市名の結果をとっておく時間（秒）。無料枠を使い切られないようにする
export const CACHE_SECONDS = 600;

// 天気会社の返事を待つ最長の時間（ミリ秒）
export const UPSTREAM_TIMEOUT_MS = 8000;

// 都市を探したときに出す候補の数（OpenWeatherMap の上限は5）
export const GEOCODE_LIMIT = 5;

// 都市名の文字数の上限
export const MAX_QUERY_LENGTH = 50;

// 最初に開いたときに出す都市（住んでいる地域が分からないよう、東京にしておく）
export const DEFAULT_PLACE = {
  name: "東京都",
  region: "日本",
  lat: 35.6895,
  lon: 139.6917,
};

// 現在地を調べるのを諦めるまでの時間（ミリ秒）
export const GEOLOCATION_TIMEOUT_MS = 10000;

// 最後に見た場所を覚えておく、ブラウザの中の保存場所（localStorage）の名前。
// 中身の形を変えるときは v1 → v2 のように名前も変え、古い中身を読まないようにする
export const LAST_PLACE_STORAGE_KEY = "weather-app:last-place:v1";

// 降水確率がこの値（%）以上の時間を「雨のおそれ」として目立たせる
export const RAIN_POP_THRESHOLD = 50;

// 降水確率がこの値（%）以上で、雨のおそれが無い日は「雨の心配は少なめ」、これ未満は「雨の心配なし」と出す
export const LIGHT_RAIN_POP = 30;
