// Fetch transcripts for YouTube lecture videos.
// Strategy:
//   1. Pull the video's own captions via youtubei.js (free, fast, exact).
//   2. If no captions exist, fall back to Gemini's video understanding by
//      passing the YouTube URL directly (free tier supports public videos).

import { Innertube, Log } from "youtubei.js";
import { generateText } from "./modelChain.js";
import { withBackoff } from "./rateLimiter.js";

// youtubei.js logs verbose parser warnings for unrelated page components
Log.setLevel(Log.Level.ERROR);

let innertubePromise = null;
const getInnertube = () => {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({ retrieve_player: false });
  }
  return innertubePromise;
};

export const extractYouTubeId = (url) => {
  if (!url || typeof url !== "string") return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(url)) return url;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    if (host === "youtu.be") return u.pathname.split("/")[1] || null;
    if (["youtube.com", "m.youtube.com"].includes(host)) {
      if (u.pathname === "/watch") return u.searchParams.get("v");
      const shorts = u.pathname.match(/^\/shorts\/([^/?]+)/);
      if (shorts) return shorts[1];
      const embed = u.pathname.match(/^\/embed\/([^/?]+)/);
      if (embed) return embed[1];
      const live = u.pathname.match(/^\/live\/([^/?]+)/);
      if (live) return live[1];
    }
    if (host.endsWith("youtube-nocookie.com")) {
      const embed = u.pathname.match(/^\/embed\/([^/?]+)/);
      if (embed) return embed[1];
    }
  } catch {
    return null;
  }
  return null;
};

const toResult = (parsed) => {
  if (!parsed.length) throw new Error("No caption segments found");
  return {
    segments: parsed,
    text: parsed.map((s) => s.text).join(" "),
    source: "youtube-captions",
  };
};

// Tier 1: YouTube's transcript panel API.
const fetchViaTranscriptApi = async (info) => {
  const transcriptInfo = await info.getTranscript();
  const segments =
    transcriptInfo?.transcript?.content?.body?.initial_segments || [];
  return toResult(
    segments
      .map((segment) => ({
        text: String(segment?.snippet?.text || "").replace(/\s+/g, " ").trim(),
        startMs: Number(segment?.start_ms) || 0,
        endMs: Number(segment?.end_ms) || 0,
      }))
      .filter((s) => s.text)
  );
};

// Tier 2: the caption track's timedtext URL (json3 format).
const fetchViaTimedText = async (info) => {
  const tracks = info.captions?.caption_tracks || [];
  if (!tracks.length) throw new Error("Video has no caption tracks");
  const track =
    tracks.find((t) => String(t.language_code).startsWith("en")) || tracks[0];
  const res = await fetch(`${track.base_url}&fmt=json3`);
  const body = await res.text();
  if (!res.ok || !body) {
    throw new Error(`timedtext returned ${res.status} (${body.length} bytes)`);
  }
  const data = JSON.parse(body);
  return toResult(
    (data.events || [])
      .filter((e) => Array.isArray(e.segs))
      .map((e) => ({
        text: e.segs
          .map((s) => s.utf8 || "")
          .join("")
          .replace(/\s+/g, " ")
          .trim(),
        startMs: Number(e.tStartMs) || 0,
        endMs: (Number(e.tStartMs) || 0) + (Number(e.dDurationMs) || 0),
      }))
      .filter((s) => s.text)
  );
};

// Fetch the caption track. Returns { segments, text, source } or throws.
// YouTube blocks different endpoints for different networks/clients, so we
// try the transcript API first and raw timedtext second.
const fetchCaptions = async (videoId) => {
  const yt = await getInnertube();
  const info = await yt.getInfo(videoId);
  try {
    return await fetchViaTranscriptApi(info);
  } catch (error) {
    console.warn(
      `[rag] transcript API failed for ${videoId} (${error.message}); trying timedtext`
    );
    return fetchViaTimedText(info);
  }
};

// Fall back to Gemini transcribing the video from its URL.
const transcribeWithGemini = async (videoId) => {
  const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const { text, model } = await generateText({
    prompt:
      "Transcribe the spoken content of this video as accurately as possible. " +
      "Output ONLY the transcript as plain text. Insert a timestamp marker in " +
      "the form [mm:ss] at the start of each new topic or roughly every 30 " +
      "seconds of speech. Do not add commentary, headings, or descriptions of visuals.",
    videoUrl,
    temperature: 0.1,
    maxOutputTokens: 32768,
  });
  const clean = text.trim();
  if (clean.length < 40) {
    throw new Error("Gemini returned an unusably short transcript");
  }
  console.log(`[rag] transcribed ${videoId} with ${model}`);
  return { segments: null, text: clean, source: "gemini-video" };
};

// Main entry: returns { segments|null, text, source }.
export const fetchYouTubeTranscript = async (lectureUrl) => {
  const videoId = extractYouTubeId(lectureUrl);
  if (!videoId) {
    throw new Error(`Not a recognizable YouTube URL: ${lectureUrl}`);
  }
  try {
    return await withBackoff(() => fetchCaptions(videoId), {
      retries: 1,
      baseDelayMs: 1000,
      label: `captions ${videoId}`,
    });
  } catch (error) {
    console.warn(
      `[rag] captions unavailable for ${videoId} (${error.message}); falling back to Gemini transcription`
    );
    return transcribeWithGemini(videoId);
  }
};
