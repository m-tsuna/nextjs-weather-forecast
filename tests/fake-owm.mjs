// テスト用の「にせの OpenWeatherMap」。本物の無料枠を使わず、答えの分かるデータを返す。
// 使い方：node tests/fake-owm.mjs [番号]   （FAKE_MODE=401 / 429 で、エラーを返すようにできる）
// アプリ側は OPENWEATHER_BASE_URL=http://127.0.0.1:4010 で、ここに向ける。
import http from "node:http";

const PORT = Number(process.argv[2] ?? 4010);
const MODE = process.env.FAKE_MODE ?? "ok";
const JST = 9 * 3600;

// 受け取った問い合わせの記録（鍵が付いていたか・何回来たか）。/__log で見られる
const log = [];

// 都市の候補。本物の OpenWeatherMap の返事の形をまねる（2026-12-18 に本物で確かめた）
//   「札幌」は0件で「札幌市」なら1件／「横浜」は都道府県の無い同じ名前が並び、外国の地名も混ざる／日本の地名には state が無い
const PLACES = {
  札幌: [],
  札幌市: [{ name: "Sapporo", local_names: { ja: "札幌市" }, lat: 43.0618, lon: 141.3545, country: "JP" }],
  横浜: [
    { name: "Yokohama", local_names: { ja: "横浜" }, lat: 41.08, lon: 141.25, country: "JP" },
    { name: "Hengbang", local_names: { ja: "横浜" }, lat: 31.1, lon: 121.2, country: "CN", state: "Shanghai" },
    { name: "Yokohama", local_names: { ja: "横浜" }, lat: 34.6, lon: 133.9, country: "JP" },
  ],
  横浜市: [{ name: "Yokohama", local_names: { ja: "横浜市" }, lat: 35.4437, lon: 139.638, country: "JP" }],
  那覇市: [{ name: "Naha", local_names: { ja: "那覇市" }, lat: 26.2124, lon: 127.6809, country: "JP" }],
};

// 場所ごとに少し違う数にする（どの都市の天気か画面で見分けるため）。東京=0、札幌=-10、那覇=+10、横浜市=+3（北緯35.5より南で30より北）
function offset(lat) {
  if (lat > 40) return -10;
  if (lat < 30) return 10;
  if (lat < 35.5) return 3;
  return 0;
}

// 今から5日分（40コマ）の予報。気温 = 基準 + 日の番号 + 時/3、降水確率 = 日の番号 × 20%（12〜18時。ほかの時間はその半分）
function forecast(lat) {
  const now = Math.floor(Date.now() / 1000);
  const start = Math.ceil(now / 10800) * 10800; // 次の3時間の区切り
  const base = 10 + offset(lat);
  const todayJst = Math.floor((now + JST) / 86400);
  const list = Array.from({ length: 40 }, (_, i) => {
    const dt = start + i * 10800;
    const dayIndex = Math.floor((dt + JST) / 86400) - todayJst;
    const hour = new Date((dt + JST) * 1000).getUTCHours();
    return {
      dt,
      main: { temp: base + dayIndex + hour / 3, humidity: 40 + dayIndex * 10 },
      weather: [dayIndex % 2 ? { id: 500, description: "小雨", icon: "10d" } : { id: 800, description: "晴天", icon: "01d" }],
      // 12時・15時・18時は その日の最大、ほかは半分（例：3日後は 12〜18時が60%、ほかは30%）
      pop: Math.min(1, dayIndex * 0.2) * (hour >= 12 && hour <= 18 ? 1 : 0.5),
      // 雨の量は本物と同じく「直前3時間」の量。12〜21時に降る日は、15・18・21時のコマが量を持つ
      // （画面では 12・15・18時の行に出る）。本物も降らない時間は rain が無い
      ...(dayIndex * 0.2 >= 0.5 && hour >= 15 && hour <= 21 ? { rain: { "3h": 1.25 } } : {}),
    };
  });
  return { list, city: { timezone: JST } };
}

function current(lat) {
  return {
    dt: Math.floor(Date.now() / 1000),
    timezone: JST,
    main: { temp: 10.4 + offset(lat), feels_like: 8.6 + offset(lat), humidity: 45 },
    weather: [{ id: 800, description: "晴天", icon: "01d" }],
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const send = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (url.pathname === "/__log") return send(200, log);

  const appid = url.searchParams.get("appid");
  log.push({ path: url.pathname, hasKey: Boolean(appid), lat: url.searchParams.get("lat") });
  if (!appid || MODE === "401") return send(401, { cod: 401, message: "Invalid API key." });
  if (MODE === "429") return send(429, { cod: 429, message: "limit" });

  const lat = Number(url.searchParams.get("lat"));
  switch (url.pathname) {
    case "/geo/1.0/direct":
      return send(200, PLACES[url.searchParams.get("q")] ?? []);
    case "/geo/1.0/reverse":
      return send(200, [{ name: "Yokohama", local_names: { ja: "横浜市" }, lat, lon: 139.64, country: "JP" }]);
    case "/data/2.5/weather":
      return send(200, current(lat));
    case "/data/2.5/forecast":
      return send(200, forecast(lat));
    default:
      return send(404, { cod: 404 });
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`fake OpenWeatherMap: http://127.0.0.1:${PORT} (${MODE})`));
