// 月のカレンダー。予報のある日だけ押せて、押すとその日を選ぶ。
// 予報の期間が月をまたぐときは「前の月」「次の月」で切り替える。
"use client";

import { useState } from "react";

type Props = {
  availableDates: string[]; // 予報のある日（例：2026-12-20）。古い順
  today: string; // その都市の今日
  selected: string; // 選んでいる日
  onSelect: (date: string) => void;
};

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// "2026-12-20" → 年・月（1〜12）・日
function parse(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return { y, m, d };
}
const pad = (n: number) => String(n).padStart(2, "0");

// その日の曜日（0=日曜）。時差の影響を受けないよう UTC で数える
export function weekdayOf(date: string): number {
  const { y, m, d } = parse(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// 画面に出す日付（例：12月20日（土））
export function formatDate(date: string): string {
  const { m, d } = parse(date);
  return `${m}月${d}日（${WEEKDAYS[weekdayOf(date)]}）`;
}

export default function Calendar({ availableDates, today, selected, onSelect }: Props) {
  // 予報のある月の一覧（例：["2026-12", "2027-01"]）
  const months = [...new Set(availableDates.map((d) => d.slice(0, 7)))];
  const [shown, setShown] = useState(selected.slice(0, 7));
  const index = Math.max(0, months.indexOf(shown));
  const current = months[index] ?? today.slice(0, 7);
  const { y, m } = parse(`${current}-01`);

  const available = new Set(availableDates);
  const firstWeekday = weekdayOf(`${current}-01`);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array<null>(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${current}-${pad(i + 1)}`),
  ];

  const navButton =
    "min-h-11 min-w-11 rounded-lg px-3 text-base font-semibold text-blue-700 hover:bg-blue-50 disabled:invisible";

  return (
    <section aria-label="日付を選ぶカレンダー" className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          className={navButton}
          disabled={index === 0}
          onClick={() => setShown(months[index - 1])}
        >
          ‹ 前の月
        </button>
        <h2 className="text-lg font-bold" aria-live="polite">
          {y}年{m}月
        </h2>
        <button
          type="button"
          className={navButton}
          disabled={index >= months.length - 1}
          onClick={() => setShown(months[index + 1])}
        >
          次の月 ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center" role="grid">
        {WEEKDAYS.map((w, i) => (
          <div
            key={w}
            role="columnheader"
            className={`py-1 text-sm font-semibold ${i === 0 ? "text-red-700" : i === 6 ? "text-blue-700" : "text-slate-600"}`}
          >
            {w}
          </div>
        ))}
        {cells.map((date, i) => {
          if (!date) return <div key={`blank-${i}`} aria-hidden="true" />;
          const day = parse(date).d;
          const ok = available.has(date);
          const isSelected = date === selected;
          const isToday = date === today;
          return (
            <button
              key={date}
              type="button"
              data-date={date}
              disabled={!ok}
              aria-pressed={isSelected}
              aria-label={`${formatDate(date)}${isToday ? "・今日" : ""}${ok ? "" : "・予報なし"}`}
              onClick={() => onSelect(date)}
              className={[
                "flex min-h-12 flex-col items-center justify-center rounded-lg text-base leading-tight",
                !ok ? "cursor-not-allowed text-slate-300" : "",
                ok && !isSelected ? "bg-blue-50 font-semibold text-slate-900 hover:bg-blue-100" : "",
                // 選んだ日は色だけでなく、太字と太い枠でも分かるようにする
                isSelected ? "bg-blue-700 font-extrabold text-white ring-4 ring-blue-300" : "",
              ].join(" ")}
            >
              {day}
              {isToday && <span className="text-xs font-bold">今日</span>}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-sm text-slate-600">青い日（今日から5日先まで）を押すと、その日の予報に切り替わります。</p>
    </section>
  );
}
