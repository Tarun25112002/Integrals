// Text chunking utilities: paragraph/sentence-aware splitting with overlap,
// plus a variant that preserves transcript timestamps.

const DEFAULT_CHUNK_SIZE = 1500;
const DEFAULT_OVERLAP = 200;

const normalize = (text) =>
  String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const splitSentences = (text) =>
  text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(\[])/)
    .flatMap((s) => (s.length > DEFAULT_CHUNK_SIZE ? s.match(/.{1,1200}/gs) || [] : [s]));

// Split plain text into overlapping chunks, breaking on paragraph and then
// sentence boundaries so chunks stay semantically coherent.
export const chunkText = (
  text,
  { chunkSize = DEFAULT_CHUNK_SIZE, overlap = DEFAULT_OVERLAP } = {}
) => {
  const clean = normalize(text);
  if (!clean) return [];
  if (clean.length <= chunkSize) return [clean];

  const units = clean
    .split(/\n\n+/)
    .flatMap((p) => (p.length > chunkSize ? splitSentences(p) : [p]))
    .filter(Boolean);

  const chunks = [];
  let current = "";
  for (const unit of units) {
    if (current && current.length + unit.length + 1 > chunkSize) {
      chunks.push(current.trim());
      // Carry a tail of the previous chunk for context overlap.
      current = current.slice(-overlap) + "\n" + unit;
    } else {
      current = current ? current + "\n" + unit : unit;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.filter((c) => c.length > 20);
};

const formatTimestamp = (ms) => {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

// Build chunks from timed transcript segments ({ text, startMs, endMs }).
// Each chunk is prefixed with its start timestamp so answers and notes can
// point students back to the right moment in the video.
export const chunkSegments = (
  segments,
  { chunkSize = DEFAULT_CHUNK_SIZE } = {}
) => {
  const chunks = [];
  let buffer = [];
  let bufferLen = 0;
  let startMs = null;
  let endMs = null;

  const flush = () => {
    if (!buffer.length) return;
    const text = buffer.join(" ").replace(/\s+/g, " ").trim();
    if (text.length > 20) {
      chunks.push({
        text: `[${formatTimestamp(startMs)}] ${text}`,
        startTime: Math.floor(startMs / 1000),
        endTime: Math.ceil(endMs / 1000),
      });
    }
    buffer = [];
    bufferLen = 0;
    startMs = null;
  };

  for (const segment of segments || []) {
    const text = String(segment.text || "").trim();
    if (!text) continue;
    if (startMs === null) startMs = segment.startMs ?? 0;
    endMs = segment.endMs ?? segment.startMs ?? endMs ?? 0;
    buffer.push(text);
    bufferLen += text.length + 1;
    if (bufferLen >= chunkSize) flush();
  }
  flush();
  return chunks;
};
