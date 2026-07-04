// Extract plain text from uploaded course documents (PDF, DOCX, DOC, TXT/MD).

import mammoth from "mammoth";
import WordExtractor from "word-extractor";
// pdf-parse's index.js runs debug code when imported directly; use the lib entry.
import pdfParse from "pdf-parse/lib/pdf-parse.js";

const wordExtractor = new WordExtractor();

export const SUPPORTED_EXTENSIONS = ["pdf", "docx", "doc", "txt", "md"];

export const getExtension = (fileName) =>
  String(fileName || "").split(".").pop().toLowerCase();

export const isSupportedDocument = (fileName) =>
  SUPPORTED_EXTENSIONS.includes(getExtension(fileName));

const normalizeText = (text) =>
  String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

// Returns { text, fileType }. Throws on unsupported/unreadable files.
export const extractTextFromFile = async ({ buffer, fileName }) => {
  const ext = getExtension(fileName);
  let text = "";

  switch (ext) {
    case "pdf": {
      const result = await pdfParse(buffer);
      text = result.text;
      break;
    }
    case "docx": {
      const result = await mammoth.extractRawText({ buffer });
      text = result.value;
      break;
    }
    case "doc": {
      const doc = await wordExtractor.extract(buffer);
      text = [doc.getBody(), doc.getFootnotes(), doc.getEndnotes()]
        .filter(Boolean)
        .join("\n");
      break;
    }
    case "txt":
    case "md": {
      text = buffer.toString("utf8");
      break;
    }
    default:
      throw new Error(
        `Unsupported file type ".${ext}". Supported: ${SUPPORTED_EXTENSIONS.join(", ")}`
      );
  }

  const clean = normalizeText(text);
  if (clean.length < 50) {
    throw new Error(
      "Could not extract readable text from this file (it may be scanned images or empty)."
    );
  }
  return { text: clean, fileType: ext };
};
