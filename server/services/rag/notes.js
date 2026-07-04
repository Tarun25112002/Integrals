// Structured note generation from transcripts and documents.
// Long sources are summarized map-reduce style so we stay well within model
// context limits and keep individual calls small for free-tier quotas.

import { generateText } from "./modelChain.js";

const SINGLE_PASS_LIMIT = 60_000; // chars
const SECTION_SIZE = 40_000;

const NOTES_SYSTEM = `You are an expert educator creating study notes for students.
Write clear, well-organized notes in GitHub-flavored Markdown. Ground every
statement strictly in the provided source material — do not invent facts that
are not present in it.`;

const notesPrompt = ({ title, sourceLabel, text }) => `Create comprehensive, structured study notes from the following ${sourceLabel}.

TITLE: ${title}

REQUIRED STRUCTURE:
# ${title} — Study Notes
## 📋 Overview
(2-3 sentence summary of what this covers)
## 🎯 Key Concepts
(bulleted list of the main ideas, each with a one-line explanation)
## 📝 Detailed Notes
(organized sections with headings; use bullet points, **bold** key terms,
tables for comparisons, and fenced code blocks for any code or formulas.
If the source contains timestamps like [mm:ss], keep the most relevant ones
next to the matching points so students can jump to that part of the video.)
## 💡 Important Definitions
(term: definition list — only terms actually defined in the source)
## ✅ Quick Revision Summary
(5-8 bullet takeaways)
## ❓ Self-Check Questions
(3-5 questions with brief answers, based only on this material)

SOURCE MATERIAL:
"""
${text}
"""

Respond with ONLY the Markdown notes.`;

const sectionSummaryPrompt = (title, index, total, text) => `The following is part ${index} of ${total} of "${title}".
Write a detailed outline of THIS PART ONLY: key points, definitions, examples,
formulas/code, and any timestamps like [mm:ss]. Use Markdown bullets. Be
thorough but do not invent anything not present in the text.

"""
${text}
"""`;

// Generate notes from raw source text. Returns { contentMarkdown, model }.
export const generateNotesFromText = async ({ title, sourceLabel, text }) => {
  const clean = String(text || "").trim();
  if (clean.length < 100) {
    throw new Error("Source content is too short to generate meaningful notes.");
  }

  let sourceText = clean;

  // Map-reduce for very long sources: outline each section, then build the
  // final notes from the combined outlines.
  if (clean.length > SINGLE_PASS_LIMIT) {
    const sections = [];
    for (let i = 0; i < clean.length; i += SECTION_SIZE) {
      sections.push(clean.slice(i, i + SECTION_SIZE + 500));
    }
    const outlines = [];
    for (let i = 0; i < sections.length; i++) {
      const { text: outline } = await generateText({
        system: NOTES_SYSTEM,
        prompt: sectionSummaryPrompt(title, i + 1, sections.length, sections[i]),
        temperature: 0.2,
        maxOutputTokens: 4096,
      });
      outlines.push(outline);
    }
    sourceText = outlines.join("\n\n");
  }

  const { text: contentMarkdown, model, provider } = await generateText({
    system: NOTES_SYSTEM,
    prompt: notesPrompt({ title, sourceLabel, text: sourceText.slice(0, SINGLE_PASS_LIMIT) }),
    temperature: 0.3,
    maxOutputTokens: 8192,
  });

  return { contentMarkdown: contentMarkdown.trim(), model: `${provider}/${model}` };
};
