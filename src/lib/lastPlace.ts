// 最後に見た場所を、ブラウザの中の保存場所（localStorage）に覚えて・読み出すファイル。
// 保存先はその端末だけで、サーバーには送らない。
import { LAST_PLACE_STORAGE_KEY } from "./config";

// 覚えておく場所。here は「現在地で見た場所か」
export type SavedPlace = { name: string; region: string; lat: number; lon: number; here: boolean };

// 読み出した中身が、覚えた形のとおりかを確かめる（手で書き換えられた・壊れた中身を使わない）
export function parseSavedPlace(raw: string | null): SavedPlace | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const p = v as Record<string, unknown>;
  const isText = (s: unknown) => typeof s === "string" && s.length <= 80;
  const inRange = (n: unknown, max: number) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= max;
  if (!isText(p.name) || (p.name as string).trim() === "" || !isText(p.region)) return null;
  if (!inRange(p.lat, 90) || !inRange(p.lon, 180) || typeof p.here !== "boolean") return null;
  return { name: p.name as string, region: p.region as string, lat: p.lat as number, lon: p.lon as number, here: p.here };
}

// 覚えた場所を読む。無い・壊れているときは null（壊れた中身は消す）。
// localStorage が使えないブラウザ（一部のプライベートモードなど）でも止まらないようにする
export function loadSavedPlace(): SavedPlace | null {
  try {
    const raw = localStorage.getItem(LAST_PLACE_STORAGE_KEY);
    const place = parseSavedPlace(raw);
    if (raw !== null && !place) localStorage.removeItem(LAST_PLACE_STORAGE_KEY);
    return place;
  } catch {
    return null;
  }
}

// 場所を覚える（覚えられなくても、天気の表示は続ける）
export function savePlace(place: SavedPlace) {
  try {
    localStorage.setItem(LAST_PLACE_STORAGE_KEY, JSON.stringify(place));
  } catch {
    // 保存できないブラウザでは、次に開いたとき東京が出るだけなので何もしない
  }
}
