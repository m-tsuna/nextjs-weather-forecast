// 受け入れテスト（T1〜T17・課題3の T23〜）を、画面に出さない Chrome で自動で行うスクリプト。
// にせの OpenWeatherMap（tests/fake-owm.mjs）を使うので、本物の鍵も無料枠も使わない。
// 使い方：npm run build のあと node tests/e2e.mjs
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";

// ===== 設定 =====
const APP_PORT = 3100;
const FAKE_PORT = 4010;
const BASE = `http://localhost:${APP_PORT}`;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FAKE_KEY = "test-key-XYZ123"; // テスト用のにせの鍵。ブラウザに出てこないかを確かめる
const ARGS = ["--disable-component-update", "--disable-background-networking", "--no-first-run"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(no, name, ok, detail = "") {
  results.push({ no, name, ok });
  console.log(`${ok ? "✅" : "❌"} ${no} ${name}${detail ? `（${detail}）` : ""}`);
}

// ===== サーバーを立てる・止める =====
// テストが途中で落ちても、立てたサーバーを必ず止める（残ると次のテストが古いサーバーにつながる）
const started = [];
process.on("exit", () => started.forEach((p) => p.kill("SIGINT")));
function start(cmd, args, env) {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  started.push(p);
  p.output = "";
  p.stdout.on("data", (d) => (p.output += d));
  p.stderr.on("data", (d) => (p.output += d));
  return p;
}
async function waitFor(url) {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(url);
      return;
    } catch {
      await sleep(200);
    }
  }
  throw new Error(`${url} が立ち上がりません`);
}
// 場面ごとに、アプリ（next start）とにせの OpenWeatherMap を立て直す（サーバーの中のとっておきを消すため）
async function scenario({ key = FAKE_KEY, mode = "ok", base = `http://127.0.0.1:${FAKE_PORT}` }) {
  const fake = start("node", ["tests/fake-owm.mjs", String(FAKE_PORT)], { FAKE_MODE: mode });
  const env = { OPENWEATHER_BASE_URL: base, PORT: String(APP_PORT) };
  // 鍵の無い場面では、手元の .env.local の鍵も入らないよう空にする（Next.js は空でない環境変数を優先する）
  env.OPENWEATHER_API_KEY = key ?? "";
  const app = start("npx", ["next", "start", "-p", String(APP_PORT)], env);
  await waitFor(`http://127.0.0.1:${FAKE_PORT}/__log`);
  await waitFor(BASE);
  return {
    log: async () => (await fetch(`http://127.0.0.1:${FAKE_PORT}/__log`)).json(),
    stop: async () => {
      app.kill("SIGINT");
      fake.kill("SIGINT");
      await sleep(500);
    },
    app,
  };
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ARGS });

async function newPage() {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  return { context, page };
}
async function open(page) {
  await page.goto(BASE, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => !document.querySelector('[role="status"]'));
}
// 同じタブで開き直す。通信が止まるのを待つ（networkidle0）と puppeteer が画面を見失うことがあるので、
// 読み込みが終わったら「場所の名前が出て、読み込み中が消える」のを待つ
async function reopen(page) {
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#place-name") && !document.querySelector('[role="status"]'), { timeout: 20000 });
}
const text = (page, sel) => page.$eval(sel, (e) => e.innerText).catch(() => "");

// その都市（日本）の日付を、今日から n 日後で出す
function jstDate(n) {
  return new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
}

// ========== 場面1：ふつうに使う ==========
{
  const s = await scenario({});
  const { context, page } = await newPage();
  await open(page);

  // T1 開くと東京の今の天気
  const cur = await text(page, "section[aria-labelledby=place-name]");
  check(
    "T1",
    "開くと東京の気温・天気・湿度・降水確率",
    cur.includes("東京都") && cur.includes("10℃") && cur.includes("晴天") && cur.includes("45%") && cur.includes("降水確率"),
    cur.replace(/\s+/g, " ").slice(0, 80),
  );

  // T31 今の天気の枠に、今日の雨の一言（にせのデータの今日は降水確率0%）
  const todayRain = await text(page, "#today-rain");
  // 今日はこれから先のコマだけなので「これから：」。21時〜24時に流すと今日のコマが無いので「明日：」。
  // 見ている時間の書き方は計算のテストで確かめる
  const lateNight = new Date(Date.now() + 9 * 3600e3).getUTCHours() >= 21;
  const todayOk = todayRain.startsWith(lateNight ? "明日：☀ " : "これから：☀ ") && todayRain.includes("雨の心配なし");
  check("T31", "今の天気の枠に「これから：☀ 雨の心配なし（最大0%・〇時〜24時の予報）」（21時〜24時は「明日：」）", todayOk, todayRain);

  // T4 3日後を押すと、その日の予報に変わる
  const d3 = jstDate(3);
  await page.click(`button[data-date="${d3}"]`);
  await sleep(200);
  const day = await text(page, "#day-forecast");
  const pressed = await page.$eval(`button[data-date="${d3}"]`, (b) => ({
    pressed: b.getAttribute("aria-pressed"),
    weight: getComputedStyle(b).fontWeight,
    ring: getComputedStyle(b).boxShadow !== "none",
  }));
  console.log(day.replace(/\n/g, " "));
  check(
    "T4",
    "カレンダーで3日後を押すとその日の予報（最高20・最低13・湿度70%・降水60%）",
    day.includes("最高 20℃") && day.includes("最低 13℃") && day.includes("70%") && day.includes("60%") &&
      pressed.pressed === "true" && Number(pressed.weight) >= 700 && pressed.ring,
    `${day.split("\n")[0]} / 太さ${pressed.weight}`,
  );

  // T27 3時間ごとの表：にせのデータ（3日後＝気温 13 + 時/3、12〜18時は降水60%・雨量1.25mm、ほかは30%）と合うか
  const rows = await page.$$eval("#hourly tbody tr", (trs) =>
    trs.map((tr) => ({
      cells: [...tr.children].map((c) => c.innerText.replace(/\s+/g, " ").trim()),
      rainy: tr.dataset.rainy === "true",
      weight: Number(getComputedStyle(tr).fontWeight),
    })),
  );
  const expected = [0, 3, 6, 9, 12, 15, 18, 21].map((h) => {
    const wet = h >= 12 && h <= 18;
    return { hour: `${h}時`, temp: `${Math.round(13 + h / 3)}℃`, pop: wet ? "☂60%" : "30%", amount: wet ? "1.3mm" : "—", wet };
  });
  const tableOk =
    rows.length === 8 &&
    rows.every((r, i) => r.cells[0] === expected[i].hour && r.cells[2] === expected[i].temp && r.cells[3] === expected[i].pop && r.cells[4] === expected[i].amount);
  check("T27", "3日後の3時間ごとの表：8行・時刻・気温・降水確率・雨量がにせのデータと合う", tableOk, rows.map((r) => r.cells.join(" ")).join(" / "));

  // T28 降水確率50%以上の時間は ☂ と太字（色だけで区別しない）、ほかは付かない
  const marksOk = rows.every((r, i) =>
    expected[i].wet ? r.rainy && r.cells[3].includes("☂") && r.weight >= 700 : !r.rainy && !r.cells[3].includes("☂") && r.weight < 700,
  );
  check("T28", "降水確率50%以上の時間だけ ☂ と太字・雨量が mm で出る", marksOk, rows.map((r) => `${r.cells[0]}:${r.rainy ? "☂" : "-"}${r.weight}`).join(" "));

  // T30 雨の一言：3日後（12〜18時が60%）・2日後（最大40%）・1日後（最大20%）で変わる
  const rainText = async (n) => {
    await page.click(`button[data-date="${jstDate(n)}"]`);
    await sleep(200);
    return text(page, "#rain-summary");
  };
  const r3 = await rainText(3);
  const r2 = await rainText(2);
  const r1 = await rainText(1);
  check(
    "T30",
    "雨の一言：3日後「☂ 12時〜21時ごろ 雨のおそれ（最大60%）」・2日後「少なめ」・1日後「心配なし」",
    r3 === "☂ 12時〜21時ごろ 雨のおそれ（最大60%）" && r2 === "🌂 雨の心配は少なめ（最大40%）" && r1 === "☀ 雨の心配なし（最大20%）",
    `${r3} / ${r2} / ${r1}`,
  );
  // 一言が枠の一番上（見出しのすぐ下・天気のマークより上）にあるか
  const onTop = await page.$eval("#rain-summary", (e) => e.previousElementSibling?.tagName === "H2");
  if (!onTop) check("T30-place", "雨の一言が予報の枠の一番上にある", false);

  // T5 予報のない日は押せない（6日後は予報なし）
  const d6 = jstDate(6);
  const disabledInfo = await page.evaluate((d) => {
    const b = document.querySelector(`button[data-date="${d}"]`);
    return b ? { disabled: b.disabled, label: b.getAttribute("aria-label") } : null;
  }, d6);
  // 6日後が来月なら、今月の予報なしの日（昨日など）で確かめる
  const anyDisabled = await page.$$eval("button[data-date]:disabled", (bs) => bs.length);
  check(
    "T5",
    "予報のない日は押せない・「予報なし」と読み上げる",
    (disabledInfo ? disabledInfo.disabled && disabledInfo.label.includes("予報なし") : true) && anyDisabled > 0,
    disabledInfo ? disabledInfo.label : `押せない日 ${anyDisabled}個`,
  );

  // T6 空欄・空白だけでは「探す」が押せない
  const disabledEmpty = await page.$eval('form button[type="submit"]', (b) => b.disabled);
  await page.type("#city", "   ");
  const disabledSpace = await page.$eval('form button[type="submit"]', (b) => b.disabled);
  check("T6", "空欄・空白だけでは「探す」が押せない", disabledEmpty && disabledSpace);

  // T2 「横浜」で探すと候補が並ぶ（横浜市が一番上・日本が先・同じ名前は位置付き）→ 横浜市を選ぶ
  async function searchFor(q) {
    await page.$eval("#city", (e) => (e.value = ""));
    await page.type("#city", q);
    await page.keyboard.press("Enter");
  }
  await page.$eval("#city", (e) => (e.value = ""));
  await searchFor("横浜");
  await page.waitForFunction(() => document.body.innerText.includes("どれですか？"));
  const options = await page.$$eval("ul li button", (bs) => bs.map((b) => b.innerText.replace(/\s+/g, " ").trim()));
  await page.click("ul li button");
  await page.waitForFunction(() => document.querySelector("#place-name")?.innerText.includes("横浜市"));
  await page.waitForFunction(() => !document.querySelector('[role="status"]'));
  const yoko = await text(page, "section[aria-labelledby=place-name]");
  const selectedAfter = await page.$eval('button[aria-pressed="true"]', (b) => b.dataset.date);
  check(
    "T2",
    "「横浜」→ 横浜市が一番上・日本が先・同じ名前は北緯東経付き → 選ぶと横浜市（13℃）・選ぶ日は今日に戻る",
    options.length === 4 && options[0].startsWith("横浜市") && options[1].includes("北緯") && options[3].includes("CN") &&
      yoko.includes("13℃") && selectedAfter === jstDate(0),
    options.join(" / "),
  );

  // T3 「札幌」（本物では0件）→「札幌市」で見つかり、1件なのですぐ表示
  await searchFor("札幌");
  await page.waitForFunction(() => document.querySelector("#place-name")?.innerText.includes("札幌市"));
  await page.waitForFunction(() => !document.querySelector('[role="status"]'));
  const sapporo = await text(page, "section[aria-labelledby=place-name]");
  check("T3", "「札幌」→「札幌市」で見つけてすぐ表示（0℃）", sapporo.includes("0℃"), sapporo.split("\n")[0]);

  // T7 ありえない都市名
  await searchFor("あいうえお市");
  await page.waitForSelector('[role="alert"]');
  const notFound = await text(page, '[role="alert"]');
  check("T7", "ありえない都市名 → 見つかりません → 例を示す", notFound.includes("見つかりませんでした") && notFound.includes("→"), notFound.replace(/\n/g, " "));

  // とっておきの確認：もう一度「横浜」を探しても、にせの OpenWeatherMap に問い合わせが増えない
  const before = (await s.log()).filter((l) => l.path === "/geo/1.0/direct").length;
  await searchFor("横浜");
  await page.waitForFunction(() => document.body.innerText.includes("どれですか？"));
  const after = (await s.log()).filter((l) => l.path === "/geo/1.0/direct").length;
  check("T8", "同じ都市名をもう一度探すと、とっておいた結果を使う（天気会社への問い合わせが増えない）", after === before, `${before} → ${after}`);

  // T9 現在地（許可する）
  await context.overridePermissions(BASE, ["geolocation"]);
  await page.setGeolocation({ latitude: 35.4437, longitude: 139.638 });
  await page.click("::-p-text(📍 現在地の天気)");
  await page.waitForFunction(() => document.querySelector("#place-name")?.innerText.includes("横浜市"), { timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('[role="status"]'));
  const yokohama = await text(page, "section[aria-labelledby=place-name]");
  check("T9", "現在地（許可）→ 横浜市の天気（13℃）", yokohama.includes("横浜市") && yokohama.includes("13℃"), yokohama.split("\n")[0]);

  // T16 ブラウザに届く HTML・JS・API の返事に鍵が入っていない
  const html = await (await fetch(BASE)).text();
  const scripts = [...html.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1]);
  let leaked = html.includes(FAKE_KEY);
  for (const src of scripts) leaked ||= (await (await fetch(BASE + src)).text()).includes(FAKE_KEY);
  const api = await (await fetch(`${BASE}/api/weather?lat=35.69&lon=139.69`)).text();
  leaked ||= api.includes(FAKE_KEY);
  const noKey = (await s.log()).filter((l) => !l.hasKey);
  const keyUsed = noKey.length === 0;
  check("T16", "ブラウザに届く HTML・JS・API の返事に鍵が入っていない（サーバーは鍵を付けて呼んでいる）", !leaked && keyUsed, `JS ${scripts.length}個を確認・鍵が入っている=${leaked}・鍵なしの問い合わせ${JSON.stringify(noKey)}`);

  // T13（形）スマホ幅で横にはみ出さない・ボタン44px以上・文字14px以上
  const layout = await page.evaluate(() => {
    const small = [...document.querySelectorAll("button")]
      .filter((b) => !b.dataset.date && b.offsetParent && b.getBoundingClientRect().height < 44)
      .map((b) => b.innerText);
    const cal = [...document.querySelectorAll("button[data-date]")].every((b) => b.getBoundingClientRect().height >= 44);
    const tiny = [...document.querySelectorAll("main *")]
      .filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
      .filter((e) => parseFloat(getComputedStyle(e).fontSize) < 14)
      .map((e) => e.innerText);
    return { overflow: document.documentElement.scrollWidth > innerWidth, small, cal, tiny };
  });
  check(
    "T17",
    "幅390pxで横にはみ出さない・ボタン44px以上・文字14px以上（カレンダーの「今日」12pxを除く）",
    !layout.overflow && layout.small.length === 0 && layout.cal && layout.tiny.every((t) => t === "今日"),
    JSON.stringify(layout),
  );

  // T15 ブラウザが圏外のとき
  await page.setOfflineMode(true);
  await searchFor("那覇");
  await page.waitForFunction(() => document.querySelector('[role="alert"]')?.innerText.includes("インターネット"));
  check("T15", "ブラウザが圏外 → 「インターネットにつながっていません → 〜」", true, (await text(page, '[role="alert"]')).replace(/\n/g, " "));
  await page.setOfflineMode(false);
  await context.close();

  // T10 現在地（断る）
  const { context: c2, page: p2 } = await newPage();
  const cdp = await browser.target().createCDPSession();
  await cdp.send("Browser.setPermission", {
    origin: BASE,
    permission: { name: "geolocation" },
    setting: "denied",
    browserContextId: c2.id,
  });
  await open(p2);
  await p2.click("::-p-text(📍 現在地の天気)");
  await p2.waitForSelector('[role="alert"]', { timeout: 10000 });
  const denied = await text(p2, '[role="alert"]');
  check("T10", "現在地（断る）→ 許可されていません → 都市名で", denied.includes("許可されていません") && denied.includes("都市名"), denied.replace(/\n/g, " "));
  await c2.close();
  await s.stop();
}

// ========== 場面2：最後に見た場所を覚える（F7） ==========
{
  const s = await scenario({});
  const { context, page } = await newPage();
  const STORAGE_KEY = "weather-app:last-place:v1";
  const placeText = async () => (await text(page, "section[aria-labelledby=place-name]")).replace(/\s+/g, " ");
  async function searchFor(q) {
    await page.$eval("#city", (e) => (e.value = ""));
    await page.type("#city", q);
    await page.keyboard.press("Enter");
  }
  await reopen(page);
  const firstTime = await placeText();

  // T23 「札幌」で探す → 開き直すと札幌市が出て「前回見た場所」
  await searchFor("札幌");
  await page.waitForFunction(() => document.querySelector("#place-name")?.innerText.includes("札幌市"));
  await page.waitForFunction(() => !document.querySelector('[role="status"]'));
  const shownAfterSearch = await page.$("#remembered");
  await reopen(page);
  const reopened = await placeText();
  check(
    "T23",
    "「札幌」で探す → 開き直すと札幌市（0℃）・「前回見た場所」と出る",
    firstTime.includes("東京都") && !firstTime.includes("前回") && !shownAfterSearch &&
      reopened.includes("札幌市") && reopened.includes("0℃") && reopened.includes("前回見た場所"),
    reopened.slice(0, 60),
  );

  // T26 エラーになった場所は覚えない（圏外で現在地を押す → つながったら開き直す）
  await context.overridePermissions(BASE, ["geolocation"]);
  await page.setGeolocation({ latitude: 35.4437, longitude: 139.638 });
  await page.setOfflineMode(true);
  await page.click("::-p-text(📍 現在地の天気)");
  await page.waitForFunction(() => document.querySelector('[role="alert"]')?.innerText.includes("インターネット"), { timeout: 10000 });
  await page.setOfflineMode(false);
  await reopen(page);
  const afterError = await placeText();
  check("T26", "エラーのあと開き直すと、前に見た場所（札幌市）のまま", afterError.includes("札幌市") && afterError.includes("前回見た場所"), afterError.slice(0, 40));

  // T24 現在地で見る → 開き直すと「前回の現在地」と、押し直しの案内
  await page.click("::-p-text(📍 現在地の天気)");
  await page.waitForFunction(() => document.querySelector("#place-name")?.innerText.includes("横浜市"), { timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('[role="status"]'));
  const reverseBefore = (await s.log()).filter((l) => l.path === "/geo/1.0/reverse").length;
  await reopen(page);
  const hereAgain = await placeText();
  const reverseAfter = (await s.log()).filter((l) => l.path === "/geo/1.0/reverse").length;
  check(
    "T24",
    "現在地で見る → 開き直すと横浜市・「前回の現在地」と「📍 現在地の天気を押して」（地名は調べ直さない）",
    hereAgain.includes("横浜市") && hereAgain.includes("前回の現在地") && hereAgain.includes("現在地の天気」を押してください") &&
      reverseAfter === reverseBefore,
    `${hereAgain.slice(0, 70)} / 逆引き ${reverseBefore} → ${reverseAfter}`,
  );

  // T25 保存の中身が壊れていても止まらず東京。壊れた中身は消える
  const broken = [];
  for (const bad of ["{壊れた", JSON.stringify({ name: "x", region: "", lat: 999, lon: 0, here: false }), "null"]) {
    // 同じタブで続けて開き直すと puppeteer が画面を見失うことがあるので、1回ずつ新しいタブで開く
    await page.evaluate((k, v) => localStorage.setItem(k, v), STORAGE_KEY, bad);
    const tab = await context.newPage();
    await tab.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await tab.goto(BASE, { waitUntil: "load" });
    await tab.waitForFunction(() => document.querySelector("#place-name") && !document.querySelector('[role="status"]'));
    const t = (await text(tab, "section[aria-labelledby=place-name]")).replace(/\s+/g, " ");
    const left = await tab.evaluate((k) => localStorage.getItem(k), STORAGE_KEY);
    await tab.close();
    // 東京を出したので、今度は東京が覚えられている（壊れた中身は残っていない）
    broken.push(t.includes("東京都") && !t.includes("前回") && left !== bad && JSON.parse(left).name === "東京都");
  }
  check("T25", "保存の中身が壊れていても止まらず東京が出て、壊れた中身は消える（3通り）", broken.every(Boolean), JSON.stringify(broken));
  await context.close();

  // T27b 公開した直後に、とっておいた古い形の返事（hours が無い）が届いても止まらない
  const { context: c3, page: p3 } = await newPage();
  await p3.setRequestInterception(true);
  p3.on("request", async (req) => {
    if (!req.url().includes("/api/weather")) return req.continue();
    const body = await (await fetch(req.url())).json();
    for (const d of body.days ?? []) delete d.hours;
    req.respond({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  const errors = [];
  p3.on("pageerror", (e) => errors.push(e.message));
  await open(p3);
  await p3.click(`button[data-date="${jstDate(3)}"]`);
  await sleep(300);
  const oldDay = await text(p3, "#day-forecast");
  const noTable = !(await p3.$("#hourly")) && !(await p3.$("#rain-summary")) && !(await p3.$("#today-rain"));
  check("T27b", "古い形の返事（hours なし）でも止まらず、日ごとの予報は出て表と雨の一言だけ出ない", errors.length === 0 && oldDay.includes("最高 20℃") && noTable, errors.join(" / ") || "エラーなし");
  await c3.close();

  // T31b 21時を過ぎて今日の予報のコマが残っていないとき（返事から今日の分を外して作る）→「明日：」
  const { context: c4, page: p4 } = await newPage();
  await p4.setRequestInterception(true);
  p4.on("request", async (req) => {
    if (!req.url().includes("/api/weather")) return req.continue();
    const body = await (await fetch(req.url())).json();
    body.days = body.days.filter((d) => d.date !== body.today);
    req.respond({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await open(p4);
  const night = await text(p4, "#today-rain");
  check("T31b", "今日のコマが残っていない夜は、今の天気の枠に「明日：〜」", night.startsWith("明日：☀ 雨の心配なし"), night);
  await c4.close();
  await s.stop();
}

// エラーの場面：開いたときに出る文と「もう一度」ボタンを確かめる
async function errorScenario(no, name, opts, expect) {
  const s = await scenario(opts);
  const { context, page } = await newPage();
  await open(page);
  const alert = await text(page, '[role="alert"]');
  const retry = await page.$("::-p-text(もう一度)");
  check(no, name, alert.includes(expect) && alert.includes("→") && Boolean(retry), alert.replace(/\n/g, " "));
  // サーバーの記録に鍵が出ていないか
  if (s.app.output.includes(FAKE_KEY)) check(`${no}-log`, "サーバーの記録に鍵が出ていない", false);
  await context.close();
  await s.stop();
}

await errorScenario("T11", "サーバーに鍵が無い → 設定されていません → 〜", { key: null }, "API キーが設定されていません");
await errorScenario("T12", "鍵が間違い（401）→ API キーが使えません → 〜", { mode: "401" }, "API キーが使えません");
await errorScenario("T13", "使いすぎ（429）→ 混み合っています → 〜", { mode: "429" }, "混み合っています");
await errorScenario("T14", "サーバーから天気会社につながらない → つながりませんでした → 〜", { base: "http://127.0.0.1:9" }, "つながりませんでした");

await browser.close();
const ng = results.filter((r) => !r.ok);
console.log(`\n${results.length - ng.length}/${results.length} OK`);
process.exit(ng.length ? 1 : 0);
