// 最初に開くページ。見出しと、天気予報アプリの本体（WeatherApp）を並べる。
import WeatherApp from "@/components/WeatherApp";

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 md:max-w-4xl px-4 pt-8 pb-16">
      <h1 className="mb-5 text-2xl font-bold">天気予報</h1>
      <WeatherApp />
      <p className="mt-8 text-sm text-slate-600">
        天気のデータ：
        <a href="https://openweathermap.org/" className="underline" target="_blank" rel="noopener noreferrer">
          OpenWeatherMap
        </a>
        （3時間ごとの予報から、日ごとの値を計算しています）
      </p>
    </main>
  );
}
