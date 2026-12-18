// 都市名から候補を探すサーバーの窓口（GET /api/geocode?q=札幌）。
// 画面はここを呼び、ここが鍵を付けて OpenWeatherMap を呼ぶ。
import { MAX_QUERY_LENGTH } from "@/lib/config";
import { AppError, CACHE_HEADERS, errorResponse, geocode } from "@/lib/openweather";

export async function GET(request: Request) {
  // URL を読むのは try の外で。ビルドのとき Next.js が「ここは開くたびに動かす」と判断する合図（エラーの形）を受け止めないため
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  try {
    if (!q) throw new AppError(400, "都市名が空です", "都市名（例：札幌）を入れてください");
    if (q.length > MAX_QUERY_LENGTH) {
      throw new AppError(400, `都市名が長すぎます（${MAX_QUERY_LENGTH}文字まで）`, "市や町の名前だけを入れてください");
    }
    const places = await geocode(q);
    return Response.json({ places }, { headers: CACHE_HEADERS });
  } catch (error) {
    return errorResponse(error);
  }
}
