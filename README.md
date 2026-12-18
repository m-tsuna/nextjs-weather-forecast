# 天気予報アプリ（nextjs-weather-forecast）

公開 URL：https://nextjs-weather-forecast-delta.vercel.app

都市名か現在地の **気温・天気・湿度・降水確率** を表示し、**カレンダーで日付を選ぶと、その日の予報（5日先まで）** に切り替わる Web アプリです。選んだ日の **3時間ごとの予報** と、**「☂ 12時〜24時ごろ 雨のおそれ」のような雨の時間の一言** も出します。天気のデータは [OpenWeatherMap](https://openweathermap.org/) の API から取得しています。

![画面](docs/screenshot.png)

## できること

- 都市名を日本語で探す（同じ名前の都市が複数あれば、地域付きの候補から選ぶ）
- 「📍 現在地の天気」ボタンで、いる場所の天気を出す
- 今の天気：気温・天気・湿度・これから3時間の降水確率・体感温度
- カレンダーで日付を選ぶ：その日の最高・最低気温、天気、湿度（平均）、降水確率（その日の最大）
- 3時間ごとの予報：選んだ日の時刻ごとの天気・気温・降水確率・雨の量（mm）。降水確率50%以上の時間は ☂（雪なら ❄）と太字
- 雨の時間を一言で：「☂ 12時〜24時ごろ 雨のおそれ（最大100%）」「🌂 雨の心配は少なめ」「☀ 雨の心配なし」。雪の日は「❄ 雪のおそれ」。今の天気の枠（「これから：〜」、夜21時を過ぎたら「明日：〜」）と、選んだ日の予報の一番上に出す
- 最後に見た場所を覚える：次に開いたときはその場所から出し、「前回見た場所」と表示（保存はブラウザの中だけ。サーバーには送らない）
- エラーのときは「何が起きたか → どうすればよいか」を表示

## 使う技術

| 分類 | 使ったもの |
|---|---|
| 言語 | TypeScript |
| 枠組み | Next.js 16.5（App Router・Route Handler）、React 19.3 |
| 見た目 | Tailwind CSS 4 |
| 天気の API | OpenWeatherMap（Current Weather・5 Day / 3 Hour Forecast・Geocoding）無料プラン |
| 保存 | ブラウザの localStorage（最後に見た場所だけ） |
| 公開 | Vercel |
| テスト | Node の `node:test`（計算）、puppeteer-core（画面の自動操作）、にせの OpenWeatherMap |

## 仕組み

```
ブラウザ（画面）──/api/weather──▶ Next.js のサーバー（Route Handler）──鍵を付けて──▶ OpenWeatherMap
```

- API キーはサーバーだけで使い、ブラウザには送りません（環境変数の名前に `NEXT_PUBLIC_` を付けない）
- 同じ場所の結果は10分間とっておき、無料枠を使い切られないようにしています
- 無料プランの予報は3時間ごとなので、日ごとの値と雨の一言はアプリの中で計算しています（`src/lib/forecast.ts`）
  - 降水確率50%以上の続いた時間を「雨のおそれ」としてまとめます（15時の行は15〜18時ごろ）。設定値は `src/lib/config.ts`
  - 雪かどうかは「雪のマーク、または表に出る気温（四捨五入）が2℃以下なら雪」で決めます
  - 予報が一部の時間しか無い日（今日の残り・5日目の朝）は「（最大0%・18時〜24時の予報）」と、見ている時間も書きます

## 事前準備

1. Node.js（20 以上）を入れる
2. [OpenWeatherMap](https://home.openweathermap.org/users/sign_up) でアカウントを作り、メールの確認をする
3. ログイン後の「API keys」のページで鍵をコピーする（登録してから使えるようになるまで、最大2時間ほどかかることがあります）

## 秘密ファイル（API キー）の用意

`.env.example` を `.env.local` という名前でコピーし、`=` の後ろに鍵を貼ります。

```
OPENWEATHER_API_KEY=ここに鍵
```

`.env.local` は `.gitignore` に入っているので GitHub には載りません。
Vercel で公開するときは、プロジェクトの Settings → Environment Variables に同じ名前・同じ値を入れます。

## 使い方

```bash
npm install
npm run dev        # http://localhost:3000 を開く
```

## テスト

```bash
npm test                       # 日ごとにまとめる・雨の一言を作る計算のテスト
npm run build && npm run test:e2e   # 画面の受け入れテスト（にせの OpenWeatherMap を使うので鍵も無料枠も使わない）
```

## 対象外

- 6日先より後の予報（OpenWeatherMap の One Call API 3.0 が必要で、カードの登録が要るため）
- 雨雲レーダー・5分ごとの雨の予報（無料プランに無いため。予報は3時間刻み）
