// 日ごとにまとめる計算（src/lib/forecast.ts）を、答えの分かるデータで確かめるテスト。
// 使い方：node --test tests/forecast.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupByDay, isSnowSlot, rainSummary, summarize, toHour, toLocal, weatherEmoji, type OwmSlot } from "../src/lib/forecast.ts";

const JST = 9 * 3600; // 日本の時差（秒）
// 世界標準時の日時 → 1970年からの秒
const utc = (iso: string) => Date.parse(`${iso}Z`) / 1000;
const slot = (iso: string, temp: number, humidity: number, pop: number, icon = "01d"): OwmSlot => ({
  dt: utc(iso),
  main: { temp, humidity },
  weather: [{ id: 800, description: `天気${icon}`, icon }],
  pop,
});

test("時差を足して、その都市の日付と時を出す（世界標準時 15時 = 日本の翌日0時）", () => {
  assert.deepEqual(toLocal(utc("2026-12-18T15:00:00"), JST), { date: "2026-12-19", hour: 0, minute: 0 });
  assert.deepEqual(toLocal(utc("2026-12-18T05:30:00"), JST), { date: "2026-12-18", hour: 14, minute: 30 });
});

test("3時間ごとの予報を日本の日付ごとにまとめる", () => {
  const list = [
    // 12/18（日本時間 18時・21時）
    slot("2026-12-18T09:00:00", 10.4, 50, 0.1, "02n"),
    slot("2026-12-18T12:00:00", 8.2, 60, 0.35, "01n"),
    // 12/19（日本時間 0時・12時・15時）
    slot("2026-12-18T15:00:00", 5.0, 70, 0.0, "01n"),
    slot("2026-12-19T03:00:00", 12.6, 40, 0.874, "10d"),
    slot("2026-12-19T06:00:00", 13.1, 45, 0.2, "04d"),
  ];
  const days = groupByDay({ list, city: { timezone: JST } });
  assert.equal(days.length, 2);

  assert.deepEqual(days[0], {
    date: "2026-12-18",
    max: 10.4,
    min: 8.2,
    humidity: 55, // (50+60)/2
    pop: 35, // 一番高い 0.35 → 35%
    description: "天気02n", // 12時に近いのは18時のコマ
    icon: "02n",
    firstHour: 18,
    lastHour: 21,
    hours: [
      { hour: 18, temp: 10.4, pop: 10, precip: null, description: "天気02n", icon: "02n" },
      { hour: 21, temp: 8.2, pop: 35, precip: null, description: "天気01n", icon: "01n" },
    ],
  });
  assert.equal(days[1].max, 13.1);
  assert.equal(days[1].min, 5.0);
  assert.equal(days[1].humidity, 52); // (70+40+45)/3 = 51.67 → 52
  assert.equal(days[1].pop, 87); // 0.874 → 87%
  assert.equal(days[1].icon, "10d"); // 12時のコマ
  assert.equal(days[1].firstHour, 0);
  assert.equal(days[1].lastHour, 15);
});

test("代表の天気は、その日で一番多い天気（お昼の1コマだけ雨でも曇りと出す）", () => {
  // 2026-12-18 に本物で起きた形：12時だけ小雨（10d）、ほかは曇り（04d・03d）
  const hours = [0, 3, 6, 9, 12, 15, 18, 21];
  const icons = ["04n", "04n", "04d", "04d", "10d", "04d", "03n", "03n"];
  const list = hours.map((h, i) =>
    slot(new Date(Date.UTC(2026, 11, 18, h) - JST * 1000).toISOString().slice(0, 19), 8, 60, 0, icons[i]),
  );
  const [day] = groupByDay({ list, city: { timezone: JST } });
  assert.equal(day.firstHour, 0);
  assert.equal(day.icon.slice(0, 2), "04"); // 曇り（04）が5コマで一番多い
  assert.equal(day.icon, "04d"); // 曇りのうち12時に近いのは 9時・15時 → 早い方の 9時
});

test("今の天気：降水確率は最初のコマ、昨日の分は外す、時刻は 14:05 の形", () => {
  const current = {
    dt: utc("2026-12-18T05:05:00"), // 日本時間 14:05
    timezone: JST,
    main: { temp: 11.5, feels_like: 9.8, humidity: 48 },
    weather: [{ id: 800, description: "晴天", icon: "01d" }],
  };
  const forecast = {
    list: [
      slot("2026-12-17T14:00:00", 3, 80, 0.9), // 日本時間 12/17 23時（昨日。外れるはず）
      slot("2026-12-18T06:00:00", 12, 50, 0.25),
    ],
    city: { timezone: JST },
  };
  const s = summarize(current, forecast);
  assert.equal(s.today, "2026-12-18");
  assert.equal(s.current.observedTime, "14:05");
  assert.equal(s.current.pop, 90); // 最初のコマ（list[0]）の値
  assert.deepEqual(
    s.days.map((d) => d.date),
    ["2026-12-18"],
  );
});

test("天気の記号を絵文字にする（昼と夜で変わる）", () => {
  assert.equal(weatherEmoji("01d"), "☀️");
  assert.equal(weatherEmoji("01n"), "🌙");
  assert.equal(weatherEmoji("10d"), "🌦️");
  assert.equal(weatherEmoji("zz"), "❔");
});

test("3時間ごとの1コマ：雨と雪の量を足して小数1桁に。降らないときは null（T27・T28）", () => {
  const rainy = { ...slot("2026-12-19T06:00:00", 7.46, 80, 0.734, "10d"), rain: { "3h": 1.23 }, snow: { "3h": 0.5 } };
  assert.deepEqual(toHour(rainy, 15), { hour: 15, temp: 7.46, pop: 73, precip: 1.7, description: "天気10d", icon: "10d" });
  // 量が0や項目が無いときは「—」にするため null
  assert.equal(toHour(slot("2026-12-19T06:00:00", 7, 80, 0.1), 15).precip, null);
  assert.equal(toHour({ ...slot("2026-12-19T06:00:00", 7, 80, 0.1), rain: { "3h": 0 } }, 15).precip, null);
  // 0.04mm のようなごく少ない量は「0mm」と見えないよう 0.1
  assert.equal(toHour({ ...slot("2026-12-19T06:00:00", 7, 80, 0.3), rain: { "3h": 0.04 } }, 15).precip, 0.1);
});

// 雨の一言のテスト用：時と降水確率（と天気の記号）だけの3時間ごとの予報
const hrs = (pops: Record<number, number>, icon = "10d") =>
  Object.entries(pops).map(([hour, pop]) => ({ hour: Number(hour), temp: 10, pop, precip: null, description: "", icon }));

test("雨の時間を一言で（T29）", () => {
  const text = (pops: Record<number, number>, icon?: string) => rainSummary(hrs(pops, icon), 50, 30).text;
  const day = (pops: number[]) => Object.fromEntries(pops.map((p, i) => [i * 3, p])); // 0時〜21時の8コマ
  // 続いている時間はまとめ、終わりは最後のコマ + 3時
  assert.equal(text(day([0, 0, 0, 20, 40, 50, 70, 30])), "☂ 15時〜21時ごろ 雨のおそれ（最大70%）");
  // 2つに分かれる・日の終わりは24時
  assert.equal(text(day([10, 10, 60, 20, 20, 20, 55, 50])), "☂ 6時〜9時ごろ・18時〜24時ごろ 雨のおそれ（最大60%）");
  // ちょうど50%は入り、49%は入らない
  assert.equal(text(day([0, 0, 0, 0, 50, 0, 0, 0])), "☂ 12時〜15時ごろ 雨のおそれ（最大50%）");
  assert.equal(text(day([0, 0, 0, 0, 49, 0, 0, 0])), "🌂 雨の心配は少なめ（最大49%）");
  // 全部が雪のマークなら「雪」
  assert.equal(text(day([0, 80, 0, 0, 0, 0, 0, 0]), "13n"), "❄ 3時〜6時ごろ 雪のおそれ（最大80%）");
  // 30%以上は少なめ、30%未満はなし
  assert.equal(text(day([0, 0, 0, 0, 30, 0, 0, 0])), "🌂 雨の心配は少なめ（最大30%）");
  assert.equal(text(day([0, 0, 0, 0, 29, 0, 0, 0])), "☀ 雨の心配なし（最大29%）");
  assert.equal(rainSummary(hrs(day([0, 0, 0, 0, 0, 0, 0, 0])), 50, 30).level, "none");
});

test("予報が一部の時間しか無い日は、見ている時間を書く（レビュー指摘1・2）", () => {
  const text = (pops: Record<number, number>) => rainSummary(hrs(pops), 50, 30).text;
  // 今日の残り（15時から）
  assert.equal(text({ 15: 10, 18: 20, 21: 0 }), "☀ 雨の心配なし（最大20%・15時〜24時の予報）");
  // 5日目の朝だけ（0〜9時）
  assert.equal(text({ 0: 10, 3: 40, 6: 10, 9: 10 }), "🌂 雨の心配は少なめ（最大40%・0時〜12時の予報）");
  // 雨のおそれでも、見ている時間を書く（5日目の朝だけで 9時が雨 → 12時より後は分からない）
  assert.equal(text({ 0: 10, 3: 10, 6: 10, 9: 60 }), "☂ 9時〜12時ごろ 雨のおそれ（最大60%・0時〜12時の予報）");
  assert.equal(text({ 15: 60, 18: 20, 21: 0 }), "☂ 15時〜18時ごろ 雨のおそれ（最大60%・15時〜24時の予報）");
});

test("雨か雪かは、まとまりごとに決める（レビュー指摘3）", () => {
  const mixed = [
    ...hrs({ 6: 80, 9: 80, 12: 80 }, "10d"),
    ...hrs({ 21: 50 }, "13n"),
  ];
  assert.equal(rainSummary(mixed, 50, 30).text, "☂ 6時〜15時ごろ（雨）・21時〜24時ごろ（雪）のおそれ（最大80%・6時〜24時の予報）");
  // 1つのまとまりの中で混ざれば「雨か雪」
  const inRun = [...hrs({ 18: 60 }, "10n"), ...hrs({ 21: 60 }, "13n")];
  assert.equal(rainSummary(inRun, 50, 30).text, "☂ 18時〜24時ごろ 雨か雪のおそれ（最大60%・18時〜24時の予報）");
});

test("時差が3時間の倍数でない都市（パリ：コマが1時・4時…22時）でも、25時のような時刻を出さない（レビュー2回目）", () => {
  const paris = (pops: Record<number, number>) => rainSummary(hrs(pops), 50, 30).text;
  const full = Object.fromEntries([1, 4, 7, 10, 13, 16, 19, 22].map((h) => [h, 10]));
  // 8コマそろった日は1日全体なので、時間を書かない
  assert.equal(paris(full), "☀ 雨の心配なし（最大10%）");
  // 22時のコマの終わりは24時
  assert.equal(paris({ ...full, 22: 60 }), "☂ 22時〜24時ごろ 雨のおそれ（最大60%）");
  assert.equal(paris({ ...full, 19: 60, 22: 70 }), "☂ 19時〜24時ごろ 雨のおそれ（最大70%）");
  // 一部の日（16時から）
  assert.equal(paris({ 16: 10, 19: 10, 22: 10 }), "☀ 雨の心配なし（最大10%・16時〜24時の予報）");
});

test("雨か雪か：その文を決めたコマだけを、1つの決め方（マーク → 雲なら気温）で見る（T33 の札幌・PR #4 のレビュー）", () => {
  const at = (hour: number, pop: number, icon: string, temp = 10) => ({ hour, temp, pop, precip: null, description: "", icon });
  const say = (hours: ReturnType<typeof at>[]) => rainSummary(hours, 50, 30).text;
  // 札幌：雪のマーク
  assert.equal(say([at(15, 37, "13n", -1), at(18, 42, "13n", -1), at(21, 20, "04n", -2)]), "🌂 雪の心配は少なめ（最大42%・15時〜24時の予報）");
  assert.equal(say([at(18, 20, "13n", -1), at(21, 0, "13n", -1)]), "☀ 雪の心配なし（最大20%・18時〜24時の予報）");
  // 雪の季節に雲のマークで降水確率だけ付く → 気温2℃以下なら雪（指摘3）
  assert.equal(say([at(18, 35, "04n", -2), at(21, 40, "04n", -2)]), "🌂 雪の心配は少なめ（最大40%・18時〜24時の予報）");
  assert.equal(say([at(18, 35, "04n", 8), at(21, 40, "04n", 8)]), "🌂 雨の心配は少なめ（最大40%・18時〜24時の予報）");
  // 少なめは 30%以上のコマだけで決める。5%の雪のコマは見ない（指摘1）
  assert.equal(say([at(15, 40, "10d"), at(18, 0, "04n"), at(21, 5, "13n", -1)]), "🌂 雨の心配は少なめ（最大40%・15時〜24時の予報）");
  // 雨のおそれの文も同じ決め方：雲のマークでも暖かければ雨、寒ければ雪（指摘2）
  assert.equal(say([at(15, 55, "04n", -1), at(18, 60, "13n", -1)]), "❄ 15時〜21時ごろ 雪のおそれ（最大60%・15時〜21時の予報）");
  // 混ざれば「雨か雪」
  assert.equal(say([at(15, 40, "10d"), at(18, 40, "13n", -1)]), "🌂 雨か雪の心配は少なめ（最大40%・15時〜21時の予報）");
  // 暖かい日の曇り0%は今までどおり「雨」
  assert.equal(say([at(18, 0, "04n"), at(21, 0, "04n")]), "☀ 雨の心配なし（最大0%・18時〜24時の予報）");
  // 寒くて乾いた日（どのコマも0%）は、見るコマが無いので「雨」（PR #4 のレビュー2回目）
  assert.equal(say([at(18, 0, "01n", 1), at(21, 0, "04n", -1)]), "☀ 雨の心配なし（最大0%・18時〜24時の予報）");
  // マークに関係なく、表に出る気温（四捨五入）が2℃以下なら雪（レビュー3・4回目：02 の雲・氷点下の雨のマーク）
  assert.equal(say([at(15, 35, "02n", -3), at(18, 30, "02n", -3)]), "🌂 雪の心配は少なめ（最大35%・15時〜21時の予報）");
  assert.equal(say([at(15, 60, "10n", -3)]), "❄ 15時〜18時ごろ 雪のおそれ（最大60%・15時〜18時の予報）");
  // 表で同じ「2℃」に見えるコマは、同じ扱い（1.6℃ も 2.4℃ も雪）
  assert.equal(isSnowSlot(at(15, 55, "04n", 1.6)), isSnowSlot(at(18, 55, "04n", 2.4)));
  assert.equal(isSnowSlot(at(15, 55, "04n", 2.5)), false); // 表では 3℃
  // 表の ☂ / ❄ も同じ決め方
  assert.equal(isSnowSlot(at(15, 60, "04n", -1)), true);
  assert.equal(isSnowSlot(at(15, 60, "04n", 5)), false);
  assert.equal(isSnowSlot(at(15, 60, "13n", 5)), true);
});
