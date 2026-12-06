import { Router } from "express";
import { Type } from "@google/genai";
import type { RowDataPacket } from "mysql2";
import { pool } from "../config/db.js";
import { ai, GEMINI_MODEL } from "../config/gemini.js";
import { authenticateToken, requireManagerOrAdmin } from "./auth.js";
import { AutoScheduleInput } from "../types/schedule.types.js";
import {
  getMoviesForSchedule,
  getRoomsForSchedule,
  getExistingShowtimes,
} from "../models/schedule.model.js";
import { scheduleWithAI } from "../services/schedule-ai.service.js";
import {
  ForecastInsightsInput,
  ForecastInsightsData,
} from "../types/insights.types.js";
import {
  getAggregatedInsightsMetrics,
  formatLocalDate,
} from "../models/insights.model.js";
import { generateAIInsights } from "../services/insights-ai.service.js";

const router = Router();

interface MoodRecommendation {
  id?: string;
  title: string;
  genre: string;
  rating?: string;
  duration?: string;
  posterUrl?: string | null;
  matchScore: number;
  aiReply: string;
  reason: string;
  displayMode?: "list" | "single";
  recommendedMovies?: ReturnType<typeof mapChatMovieCard>[];
}

/** Schema JSON: buộc model trả đúng cấu trúc, không kèm văn xuôi hay ```json */
const MOOD_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    genre: { type: Type.STRING },
    matchScore: { type: Type.NUMBER },
    aiReply: { type: Type.STRING },
    reason: { type: Type.STRING },
  },
  required: ["title", "genre", "matchScore", "aiReply", "reason"],
};

/** Fallback khi model trả JSON hỏng — không để người dùng thấy lỗi */
const FALLBACK_RECOMMENDATION: MoodRecommendation = {
  title: "Tín hiệu từ ngày mai",
  genre: "Khoa học viễn tưởng · 118 phút",
  matchScore: 97,
  aiReply:
    "AI đã ghi nhận tâm trạng của bạn và chọn ra bộ phim phù hợp nhất cho buổi xem tối nay!",
  reason:
    "Bộ phim có nội dung hấp dẫn, hình ảnh mãn nhãn và rất phù hợp với tâm trạng của bạn.",
};

//Cache kết quả theo (mood + ý kiến khách).
//Bấm lại cùng một lựa chọn sẽ trả về tức thì thay vì gọi Gemini lần nữa.
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const moodCache = new Map<string, { at: number; data: MoodRecommendation }>();

function getCached(key: string): MoodRecommendation | null {
  const hit = moodCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    moodCache.delete(key);
    return null;
  }
  return hit.data;
}

function setCached(key: string, data: MoodRecommendation): void {
  if (moodCache.size >= CACHE_MAX_ENTRIES) moodCache.clear();
  moodCache.set(key, { at: Date.now(), data });
}

/** Gemini trả lỗi timeout/abort → 504 để frontend biết mà dùng phương án dự phòng */
function isTimeoutError(err: unknown): boolean {
  const e = err as { name?: string; message?: string };
  return (
    e?.name === "AbortError" ||
    /timeout|timed out|deadline|aborted/i.test(e?.message || "")
  );
}

const FALLBACK_CHAT_MOVIES = [
  {
    id: 1,
    title: "Tín hiệu từ ngày mai",
    rating: "T13",
    genre: "Khoa học viễn tưởng · Tâm lý",
    duration_min: 118,
    synopsis: "Hành trình vượt thời gian bí ẩn và triết lý sâu sắc",
    format: "2D · Phụ đề Việt",
    poster_url: null,
    ai_recommendation: "Yếu tố tương lai và cảm xúc gia đình, phù hợp buổi hẹn có chiều sâu.",
  },
  {
    id: 2,
    title: "Qua miền ký ức",
    rating: "T13",
    genre: "Khoa học viễn tưởng",
    duration_min: 106,
    synopsis: "Chuyến du hành vào những tầng ký ức sâu thẳm",
    format: "2D · Phụ đề Việt",
    poster_url: null,
    ai_recommendation: "Hình ảnh nghệ thuật, giàu cảm xúc.",
  },
  {
    id: 3,
    title: "Chuyến tàu bình minh",
    rating: "P",
    genre: "Phiêu lưu",
    duration_min: 112,
    synopsis: "Hành trình kỳ diệu trên chuyến tàu xuyên mây",
    format: "2D · Phụ đề Việt",
    poster_url: null,
    ai_recommendation: "Phiêu lưu nhẹ nhàng, truyền cảm hứng.",
  },
  {
    id: 4,
    title: "Thành phố không ngủ",
    rating: "T18",
    genre: "Hành động",
    duration_min: 124,
    synopsis: "Rượt đuổi nghẹt thở trong màn đêm đô thị",
    format: "2D · Dolby Atmos",
    poster_url: null,
    ai_recommendation: "Nhịp độ nhanh, hành động mãn nhãn.",
  },
  {
    id: 5,
    title: "Khu rừng biết nói",
    rating: "P",
    genre: "Hoạt hình",
    duration_min: 95,
    synopsis: "Hình ảnh thiên nhiên thơ mộng chữa lành tâm hồn",
    format: "2D · Lồng tiếng",
    poster_url: null,
    ai_recommendation: "Nhẹ nhàng, phù hợp gia đình và thư giãn.",
  },
  {
    id: 6,
    title: "Mùa hè ở lại",
    rating: "T13",
    genre: "Tình cảm",
    duration_min: 102,
    synopsis: "Thanh xuân trong trẻo bên bờ biển ngập nắng",
    format: "2D · Phụ đề Việt",
    poster_url: null,
    ai_recommendation: "Lãng mạn, ngọt ngào cho các cặp đôi.",
  },
];

function detectMovieListRequest(message: string): boolean {
  const normalized = message.toLowerCase();
  const explicitSingle =
    /\b(1|một)\s+(bộ\s+)?phim\b|duy nhất|chỉ\s+1\b|chọn\s+giúp\s+1/i.test(normalized);
  if (explicitSingle) return false;

  return /(danh sách|tất cả|toàn bộ|liệt kê|những phim|các phim|mấy phim|bao nhiêu(\s+bộ)?\s*phim|có bao nhiêu|có phim gì|đang chiếu gì|phim đang chiếu|hiện đang chiếu|6\s*(bộ\s*)?phim|kể tên|gồm những phim|list\s*phim)/i.test(
    normalized
  );
}

function mapChatMovieCard(m: any) {
  return {
    id: String(m.id),
    title: m.title,
    rating: m.rating,
    genre: m.genre,
    duration: `${m.duration_min} phút`,
    synopsis: m.synopsis || m.ai_recommendation,
    format: m.format,
    posterUrl: m.poster_url,
  };
}

/**
 * POST /api/ai/chat
 * Body: { message: string }
 * Trả về câu trả lời AI tư vấn điện ảnh Cinema Management:
 * - Nếu người dùng hỏi danh sách phim -> trả về danh sách 6 bộ phim
 * - Nếu người dùng hỏi/gợi ý 1 bộ phim cụ thể -> trả về 1 bộ phim phù hợp nhất
 */
router.post("/chat", async (req, res) => {
  let activeMovies: RowDataPacket[] = [];
  let wantsMovieList = false;

  try {
    const { message } = req.body as { message?: string };

    if (!message?.trim()) {
      return res.status(400).json({ success: false, error: "message không được để trống" });
    }

    wantsMovieList = detectMovieListRequest(message);

    // 1. Lấy danh sách phim đang chiếu thực tế từ Database
    try {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, title, rating, genre, duration_min, synopsis, format, poster_url, ai_recommendation
         FROM movies
         WHERE status = 'now_showing'
         ORDER BY is_featured DESC, id ASC`
      );
      activeMovies = rows;
    } catch (dbErr) {
      console.warn("[AI /chat] Không query được movies từ DB, dùng danh sách fallback:", dbErr);
    }

    const sourceMovies: any[] =
      activeMovies.length > 0 ? activeMovies : FALLBACK_CHAT_MOVIES;

    // Kiểm tra xem người dùng có nhắc đích danh 1 bộ phim cụ thể trong câu hỏi không
    const explicitlyMentionedMovie = sourceMovies.find((m) =>
      message.toLowerCase().includes(String(m.title).toLowerCase())
    );
    if (explicitlyMentionedMovie) {
      wantsMovieList = false;
    }

    const movieListStr = sourceMovies
      .slice(0, 6)
      .map(
        (m, idx) =>
          `${idx + 1}. [ID: ${m.id}] "${m.title}" (${m.genre} · ${m.duration_min} phút · Hạng ${m.rating}) - ${m.synopsis || m.ai_recommendation || ""}`
      )
      .join("\n");

    const taskInstruction = wantsMovieList
      ? `2. Khách hàng đang muốn xem DANH SÁCH CÁC PHIM ĐANG CHIẾU. Hãy giới thiệu ngắn gọn cả 6 bộ phim đang chiếu ở trên (nêu tên chính xác trong dấu ngoặc kép kèm thể loại ngắn) để khách dễ lựa chọn.`
      : explicitlyMentionedMovie
      ? `2. Khách hàng đang hỏi cụ thể về bộ phim "${explicitlyMentionedMovie.title}". Hãy tư vấn chi tiết, hấp dẫn về đúng bộ phim "${explicitlyMentionedMovie.title}" này.`
      : `2. Tư vấn và chọn ra DUY NHẤT 1 BỘ PHIM PHÙ HỢP NHẤT trong danh sách phim đang chiếu ở trên (KHÔNG liệt kê nhiều phim).`;

    const systemPrompt = `Bạn là trợ lý AI chuyên gia điện ảnh của hệ thống rạp chiếu phim cao cấp Cinema Management tại TP. Hồ Chí Minh.
Dưới đây là danh sách các bộ phim HIỆN ĐANG CHIẾU THỰC TẾ tại rạp:
${movieListStr}

Nhiệm vụ của bạn:
1. Lắng nghe nhu cầu, cảm xúc, gu phim hoặc dịp xem phim của khách hàng.
${taskInstruction}
3. Giải thích ngắn gọn lý do vì sao phim phù hợp với khách (hình ảnh, âm thanh Dolby Atmos, cảm xúc).
4. Luôn trả lời bằng Tiếng Việt thân thiện, nhiệt tình, lịch sự, ngắn gọn${wantsMovieList ? " (tối đa 6 gạch đầu dòng ngắn)." : " (tối đa 4 câu)."}
5. QUAN TRỌNG: Hãy nhắc chính xác tên bộ phim được gợi ý trong dấu ngoặc kép để hệ thống nhận diện.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        { role: "user", parts: [{ text: systemPrompt + "\n\nKhách hàng hỏi: " + message }] },
      ],
      config: {
        temperature: 0.7,
        maxOutputTokens: wantsMovieList ? 700 : 500,
      },
    });

    const text = response.text ?? "";

    // Tìm các phim được AI nhắc đến trong câu trả lời
    const matchedMovies = sourceMovies.filter((m) =>
      text.toLowerCase().includes(String(m.title).toLowerCase())
    );

    let recommendedList: any[];
    if (wantsMovieList) {
      // Hiển thị danh sách 6 bộ phim
      recommendedList = sourceMovies.slice(0, 6);
    } else if (explicitlyMentionedMovie) {
      // Đúng 1 bộ phim khách hàng hỏi cụ thể
      recommendedList = [explicitlyMentionedMovie];
    } else {
      // Đúng 1 bộ phim phù hợp nhất theo phân tích AI
      recommendedList =
        matchedMovies.length > 0 ? [matchedMovies[0]] : [sourceMovies[0]];
    }

    return res.json({
      success: true,
      displayMode: wantsMovieList ? "list" : "single",
      reply: text,
      recommendedMovies: recommendedList.map(mapChatMovieCard),
    });
  } catch (err) {
    console.error("[AI /chat] error:", err);
    const fallbackPool: any[] =
      activeMovies.length > 0 ? activeMovies : FALLBACK_CHAT_MOVIES;
    const fallbackMovies = wantsMovieList
      ? fallbackPool.slice(0, 6)
      : [fallbackPool[0]];

    if (isTimeoutError(err)) {
      return res.status(504).json({
        success: false,
        displayMode: wantsMovieList ? "list" : "single",
        error: "AI phản hồi quá lâu, vui lòng thử lại.",
        reply: wantsMovieList
          ? "Hiện kết nối AI đang bận. Dưới đây là danh sách 6 bộ phim đang chiếu tại Cinema Management để bạn lựa chọn:"
          : `Hiện tại kết nối đến AI đang bận. Bạn có thể tham khảo ngay bộ phim nổi bật "${fallbackMovies[0].title}" đang có nhiều suất chiếu đẹp tại Cinema Management!`,
        recommendedMovies: fallbackMovies.map(mapChatMovieCard),
      });
    }
    return res.status(500).json({
      success: false,
      displayMode: wantsMovieList ? "list" : "single",
      error: "Lỗi AI, vui lòng thử lại.",
      reply: wantsMovieList
        ? "Hệ thống AI đang khởi động lại. Dưới đây là danh sách 6 bộ phim đang chiếu tại rạp:"
        : `Hệ thống AI đang khởi động lại. Mời bạn tham khảo bộ phim "${fallbackMovies[0].title}" hoặc xem thêm tại trang Lịch chiếu nhé!`,
      recommendedMovies: fallbackMovies.map(mapChatMovieCard),
    });
  }
});

/**
 * POST /api/ai/mood-recommend
 * Body: { mood?: string, userInput?: string }
 * Trả về gợi ý phim theo cảm xúc hoặc mong muốn tự do thực tế từ MySQL
 */
router.post("/mood-recommend", async (req, res) => {
  try {
    const { mood, userInput, excludeTitles } = req.body as {
      mood?: string;
      userInput?: string;
      excludeTitles?: string[];
    };

    const isNegativeOrChange = /không thích|đổi|khác|chán|bỏ qua|phim khác|bộ khác/i.test(userInput || "");
    const effectiveExcludes: string[] = Array.isArray(excludeTitles) ? [...excludeTitles] : [];
    if (isNegativeOrChange && effectiveExcludes.length === 0) {
      // Nếu khách phàn nàn "không thích phim này" mà chưa có danh sách loại trừ, mặc định tránh Tín hiệu từ ngày mai
      effectiveExcludes.push("Tín hiệu từ ngày mai");
    }

    // 1. Chỉ dùng cache khi không có yêu cầu loại trừ hoặc đổi phim
    const cacheKey = `${(mood || "").trim().toLowerCase()}|${(userInput || "").trim().toLowerCase()}|${effectiveExcludes.sort().join(",")}`;
    if (!isNegativeOrChange && effectiveExcludes.length === 0) {
      const cached = getCached(cacheKey);
      if (cached) {
        return res.json({ success: true, data: cached, cached: true, mood });
      }
    }

    const moodMap: Record<string, string> = {
      "Tò mò & khám phá": "tò mò, thích khám phá những điều mới lạ, khoa học viễn tưởng bí ẩn",
      "Chữa lành & nhẹ nhàng": "cần chữa lành, thư giãn nhẹ nhàng, giải tỏa căng thẳng",
      "Hồi hộp, giật gân": "hồi hộp, kịch tính, thích cảm giác giật gân và nghẹt thở",
      "Phiêu lưu, xúc động": "muốn phiêu lưu, khám phá những vùng đất mới và giàu cảm xúc",
      "Ngọt ngào, hoài niệm": "thích sự ngọt ngào, hoài niệm về tình yêu thanh xuân trong trẻo",
      romantic: "lãng mạn, muốn xem phim tình cảm nhẹ nhàng",
      excited: "hứng khởi, muốn xem phim hành động hoặc phiêu lưu mãn nhãn",
      relaxed: "thư giãn, muốn xem phim gia đình hoặc hài nhẹ nhàng",
      adventurous: "thích khám phá, muốn xem phim khoa học viễn tưởng hoặc phiêu lưu kỳ bí",
      thoughtful: "trầm tư, muốn xem phim tâm lý hoặc nghệ thuật có chiều sâu",
    };

    // 2. Lấy danh sách phim đang chiếu thực tế từ Database
    let activeMovies: RowDataPacket[] = [];
    try {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, title, rating, genre, duration_min, synopsis, format, poster_url, ai_recommendation
         FROM movies
         WHERE status = 'now_showing'
         ORDER BY is_featured DESC, id ASC`
      );
      activeMovies = rows;
    } catch (dbErr) {
      console.warn("[AI /mood-recommend] Lỗi query movies, dùng danh sách dự phòng:", dbErr);
    }

    const availableMovies: any[] =
      activeMovies.length > 0 ? activeMovies : FALLBACK_CHAT_MOVIES;

    // Kiểm tra người dùng có hỏi danh sách phim hay hỏi đích danh 1 bộ phim cụ thể
    const explicitlyMentionedMovie = userInput
      ? availableMovies.find((m) =>
          userInput.toLowerCase().includes(String(m.title).toLowerCase())
        )
      : undefined;

    const wantsMovieList =
      !isNegativeOrChange &&
      !explicitlyMentionedMovie &&
      Boolean(userInput && detectMovieListRequest(userInput));

    if (wantsMovieList) {
      const listMovies = availableMovies.slice(0, 6);
      const listResult: MoodRecommendation = {
        id: String(listMovies[0]?.id || "1"),
        title: `Danh sách ${listMovies.length} phim đang chiếu`,
        genre: "Tất cả thể loại · Đang chiếu tại rạp",
        matchScore: 99,
        aiReply: `Hiện tại Cinema Management đang chiếu ${listMovies.length} bộ phim đặc sắc với đa dạng thể loại từ khoa học viễn tưởng, hành động đến tình cảm và hoạt hình. Bạn xem danh sách bên dưới và chọn bộ phim muốn đặt vé nhé!`,
        reason: listMovies
          .map((m, idx) => `${idx + 1}. ${m.title} (${m.genre} · ${m.duration_min} phút)`)
          .join(" | "),
        displayMode: "list",
        recommendedMovies: listMovies.map(mapChatMovieCard),
      };

      return res.json({
        success: true,
        displayMode: "list",
        data: listResult,
        recommendedMovies: listResult.recommendedMovies,
        mood,
      });
    }

    const movieListStr = availableMovies
      .map((m, idx) => `${idx + 1}. "${m.title}" (${m.genre} · ${m.duration_min} phút · ${m.rating}) - ${m.synopsis || m.ai_recommendation || ""}`)
      .join("\n");

    let userRequirementDesc = "";
    if (userInput?.trim() && mood?.trim()) {
      const moodDesc = moodMap[mood] || mood;
      userRequirementDesc = `- Cảm xúc lựa chọn: "${moodDesc}"\n- Mong muốn / ý kiến cụ thể của khách: "${userInput.trim()}"\n👉 Bạn hãy kết hợp cả cảm xúc và mong muốn cụ thể để phân tích và đề xuất phim.`;
    } else if (userInput?.trim() && !mood?.trim()) {
      userRequirementDesc = `- Khách hàng KHÔNG chọn chủ đề cảm xúc cố định nào, mà đưa ra mong muốn cụ thể: "${userInput.trim()}"\n👉 QUAN TRỌNG: Bạn hãy phân tích thực chất mong muốn, bối cảnh và ý thích của khách hàng từ câu trên (không bị gò bó bởi chủ đề có sẵn nào) để chọn 1 bộ phim phù hợp nhất trong danh sách phim đang chiếu.`;
    } else if (mood?.trim() && !userInput?.trim()) {
      const moodDesc = moodMap[mood] || mood;
      userRequirementDesc = `- Cảm xúc / tâm trạng lựa chọn: "${moodDesc}". Khách hàng chưa nhập thêm yêu cầu cụ thể.`;
    } else {
      userRequirementDesc = `- Khách hàng muốn AI tự do tư vấn bộ phim hay nhất, được đánh giá cao nhất và phù hợp nhất để xem tối nay tại rạp.`;
    }

    if (effectiveExcludes.length > 0) {
      userRequirementDesc += `\n\n⛔ ĐẶC BIỆT LƯU Ý: Khách hàng ĐÃ XEM / KHÔNG THÍCH hoặc YÊU CẦU ĐỔI các phim sau: [${effectiveExcludes.map(t => `"${t}"`).join(", ")}].
TUYỆT ĐỐI KHÔNG ĐƯỢC ĐỀ XUẤT LẠI bất kỳ phim nào trong danh sách loại trừ này!
BẮT BUỘC CHỌN 1 BỘ PHIM KHÁC BIỆT thuộc thể loại khác trong danh sách phim đang chiếu.`;
    }

    const prompt = `Bạn là trợ lý AI chuyên gia điện ảnh cao cấp tại rạp Cinema Management.
Yêu cầu của khách hàng:
${userRequirementDesc}

Danh sách các phim hiện đang chiếu thực tế tại Cinema Management:
${movieListStr}

Hãy chọn phim thích hợp nhất với mong muốn và ý kiến thực tế của khách (KHÔNG ĐƯỢC chọn phim nằm trong danh sách loại trừ):
- title: Tên chính xác của bộ phim được chọn trong danh sách trên
- genre: Thể loại và thời lượng của phim
- matchScore: Số nguyên từ 92 đến 99 thể hiện độ tương thích
- aiReply: Câu phản hồi thân thiện, nhiệt tình bằng Tiếng Việt (khoảng 2-3 câu), trực tiếp trả lời vào mong muốn của khách (nếu khách chê phim trước, hãy xin lỗi khéo léo và giải thích vì sao phim mới này sẽ làm khách hài lòng)
- reason: Phân tích điện ảnh sâu sắc, chỉ rõ lý do vì sao bộ phim đó là lựa chọn lý tưởng.`;

    // 3. Gọi Gemini với JSON schema (có bọc try/catch chống sập khi Google API quá tải)
    let responseText = "";
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          temperature: 0.7,
          maxOutputTokens: 600,
          responseMimeType: "application/json",
          responseSchema: MOOD_SCHEMA,
        },
      });
      responseText = response.text || "";
    } catch (apiErr) {
      console.warn("[AI /mood-recommend] Gemini API tạm thời bận hoặc quá tải, chuyển sang thuật toán thông minh:", apiErr);
    }

    let resultData: MoodRecommendation;
    try {
      resultData = JSON.parse(responseText || "{}") as MoodRecommendation;
      if (!resultData?.title) throw new Error("missing title");
    } catch {
      resultData = {} as any;
    }

    // Nếu kết quả trả về vô tình vẫn trùng phim trong danh sách loại trừ, tự động chuyển sang phim hợp lệ khác
    const isExcluded = effectiveExcludes.some(
      (ex) => ex.toLowerCase() === (resultData.title || "").toLowerCase()
    );

    if (!resultData.title || isExcluded) {
      // Tìm phim hợp lệ chưa bị loại trừ
      const remainingMovies = availableMovies.filter(
        (m) => !effectiveExcludes.some((ex) => ex.toLowerCase() === m.title.toLowerCase())
      );
      const chosen =
        explicitlyMentionedMovie ||
        (remainingMovies.length > 0 ? remainingMovies[0] : availableMovies[1] || availableMovies[0]);

      let customReply = `AI đã lắng nghe yêu cầu của bạn! Đây là tác phẩm "${chosen.title}" rất phù hợp để thưởng thức tại rạp tối nay!`;
      if (isNegativeOrChange) {
        customReply = `Rất tiếc vì gợi ý trước chưa hợp gu của bạn! Cinema AI đã chọn ngay tác phẩm "${chosen.title}" với phong cách hoàn toàn khác biệt để bạn thưởng thức trọn vẹn tối nay!`;
      }

      resultData = {
        title: chosen.title,
        genre: `${chosen.genre} · ${chosen.duration_min} phút`,
        matchScore: 96,
        aiReply: customReply,
        reason: chosen.synopsis || "Tác phẩm điện ảnh đặc sắc với kịch bản hấp dẫn và hiệu ứng hình ảnh âm thanh chuẩn quốc tế.",
      };
    }

    const matchedMovieObj =
      availableMovies.find(
        (m) => String(m.title).toLowerCase() === String(resultData.title).toLowerCase()
      ) || availableMovies[0];

    resultData = {
      ...resultData,
      id: String(matchedMovieObj.id),
      rating: matchedMovieObj.rating,
      duration: `${matchedMovieObj.duration_min} phút`,
      posterUrl: matchedMovieObj.poster_url || null,
      displayMode: "single",
      recommendedMovies: [mapChatMovieCard(matchedMovieObj)],
    };

    if (!isNegativeOrChange && effectiveExcludes.length === 0) {
      setCached(cacheKey, resultData);
    }

    return res.json({
      success: true,
      displayMode: "single",
      data: resultData,
      recommendedMovies: resultData.recommendedMovies,
      recommendation: responseText,
      mood,
    });
  } catch (err) {
    console.error("[AI /mood-recommend] error:", err);
    if (isTimeoutError(err)) {
      return res
        .status(504)
        .json({ success: false, error: "AI phản hồi quá lâu, vui lòng thử lại." });
    }
    return res.status(500).json({ success: false, error: "Lỗi AI, vui lòng thử lại." });
  }
});

/**
 * POST /api/ai/admin/auto-schedule
 * Tự động xếp lịch chiếu thông minh bằng AI (Admin only)
 */
router.post(
  "/admin/auto-schedule",
  authenticateToken,
  requireManagerOrAdmin,
  async (req, res) => {
    try {
      const {
        date,
        movieIds,
        roomIds,
        cleaningBufferMinutes = 15,
      } = req.body as AutoScheduleInput;

      // 1. Kiểm tra định dạng ngày
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({
          success: false,
          message: "Ngày chiếu (date) không hợp lệ! Vui lòng dùng định dạng YYYY-MM-DD.",
        });
      }

      // 2. Kiểm tra movieIds
      if (!Array.isArray(movieIds) || movieIds.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Danh sách phim (movieIds) không được để trống!",
        });
      }

      const validMovieIds = movieIds
        .map(Number)
        .filter((id) => !isNaN(id) && id > 0);

      if (validMovieIds.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Danh sách movieIds phải chứa các ID số nguyên hợp lệ!",
        });
      }

      // 3. Kiểm tra roomIds nếu có
      let validRoomIds: number[] | undefined;
      if (roomIds !== undefined) {
        if (!Array.isArray(roomIds)) {
          return res.status(400).json({
            success: false,
            message: "Danh sách phòng (roomIds) nếu có phải là một mảng ID!",
          });
        }
        validRoomIds = roomIds
          .map(Number)
          .filter((id) => !isNaN(id) && id > 0);

        if (roomIds.length > 0 && validRoomIds.length === 0) {
          return res.status(400).json({
            success: false,
            message: "roomIds không chứa ID phòng hợp lệ!",
          });
        }
      }

      // 4. Kiểm tra cleaningBufferMinutes (mặc định 15, cho phép 15-20)
      const buffer = Number(cleaningBufferMinutes);
      if (isNaN(buffer) || buffer < 15 || buffer > 20) {
        return res.status(400).json({
          success: false,
          message: "Thời gian dọn phòng (cleaningBufferMinutes) chỉ cho phép từ 15 đến 20 phút!",
        });
      }

      // 5. Lấy dữ liệu thật từ DB
      const movies = await getMoviesForSchedule(validMovieIds);
      if (movies.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy bất kỳ phim nào trong cơ sở dữ liệu với các movieIds đã cung cấp!",
        });
      }

      const rooms = await getRoomsForSchedule(validRoomIds);
      if (rooms.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy phòng chiếu hoạt động nào phù hợp!",
        });
      }

      const existingSlots = await getExistingShowtimes(date, validRoomIds);

      // 6. Thực hiện xếp lịch thông minh (AI + Validation + Fallback)
      const result = await scheduleWithAI(
        date,
        movies,
        rooms,
        existingSlots,
        buffer
      );

      return res.json({
        success: true,
        source: result.source,
        schedule: result.schedule,
        summary: result.summary,
      });
    } catch (err: any) {
      console.error("[AI /admin/auto-schedule] error:", err);
      return res.status(500).json({
        success: false,
        message: "Lỗi máy chủ khi xếp lịch chiếu tự động!",
        error: err?.message || String(err),
      });
    }
  }
);

// Cache kết quả dự báo điều hành 5 phút theo ngày
const INSIGHTS_CACHE_TTL_MS = 5 * 60 * 1000;
const insightsCache = new Map<
  string,
  { at: number; data: ForecastInsightsData }
>();

function getCachedInsights(date: string): ForecastInsightsData | null {
  const hit = insightsCache.get(date);
  if (!hit) return null;
  if (Date.now() - hit.at > INSIGHTS_CACHE_TTL_MS) {
    insightsCache.delete(date);
    return null;
  }
  return hit.data;
}

function setCachedInsights(date: string, data: ForecastInsightsData): void {
  insightsCache.set(date, { at: Date.now(), data });
}

/**
 * POST /api/ai/admin/forecast-insights
 * Dự báo doanh thu và phân tích chuyên sâu cho ban điều hành bằng AI (Admin only)
 */
router.post(
  "/admin/forecast-insights",
  authenticateToken,
  requireManagerOrAdmin,
  async (req, res) => {
    try {
      const { date, forceRefresh } = req.body as ForecastInsightsInput;

      // 1. Kiểm tra hoặc gán ngày mặc định (hôm nay)
      let targetDate: string;
      if (date && typeof date === "string" && date.trim()) {
        const trimmed = date.trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
          return res.status(400).json({
            success: false,
            message:
              "Định dạng ngày (date) không hợp lệ! Vui lòng dùng định dạng YYYY-MM-DD.",
          });
        }
        targetDate = trimmed;
      } else {
        targetDate = formatLocalDate(new Date());
      }

      // 2. Kiểm tra cache 5 phút (nếu forceRefresh = true thì bỏ qua cache)
      if (forceRefresh) {
        insightsCache.delete(targetDate);
      } else {
        const cached = getCachedInsights(targetDate);
        if (cached) {
          return res.json({
            success: true,
            ...cached,
          });
        }
      }

      // 3. Truy vấn tổng hợp số liệu thực tế từ MySQL
      const metrics = await getAggregatedInsightsMetrics(targetDate);

      // 4. Phân tích với AI Gemini (hoặc fallback nếu lỗi)
      const insights = await generateAIInsights(metrics);

      // 5. Lưu cache 5 phút
      setCachedInsights(targetDate, insights);

      return res.json({
        success: true,
        ...insights,
      });
    } catch (err: any) {
      console.error("[AI /admin/forecast-insights] error:", err);
      return res.status(500).json({
        success: false,
        message: "Lỗi máy chủ khi tạo dự báo và phân tích điều hành!",
        error: err?.message || String(err),
      });
    }
  }
);

export default router;
