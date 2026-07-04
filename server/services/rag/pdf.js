// Renders GitHub-flavored Markdown study notes into a clean, print-ready PDF
// using PDFKit (pure JS, no headless browser / binary download required).
//
// It walks marked's block tokens and lays each one out with PDFKit's built-in
// Helvetica family. Inline formatting (**bold**, *italic*, `code`, links) is
// rendered as styled text runs. Emoji and other non-latin glyphs are stripped
// because the built-in AFM fonts cannot render them.

import PDFDocument from "pdfkit";
import { marked } from "marked";

const FONT = "Helvetica";
const FONT_BOLD = "Helvetica-Bold";
const FONT_ITALIC = "Helvetica-Oblique";
const FONT_BOLD_ITALIC = "Helvetica-BoldOblique";
const FONT_MONO = "Courier";

const COLORS = {
  text: "#1f2937",
  heading: "#0f172a",
  muted: "#6b7280",
  rule: "#e5e7eb",
  codeBg: "#f3f4f6",
  codeText: "#111827",
  accent: "#059669",
  link: "#1d4ed8",
  tableHeaderBg: "#f9fafb",
};

const HEADING_SIZES = { 1: 22, 2: 16, 3: 13, 4: 12, 5: 11, 6: 11 };

// Drop emoji / symbols the standard PDF fonts can't draw, collapsing the
// leftover whitespace so stripped headings don't start with a gap.
const stripUnsupported = (str = "") =>
  String(str)
    .replace(
      /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}️‍]/gu,
      ""
    )
    .replace(/\s{2,}/g, " ");

// Render an array of marked inline tokens as consecutive styled runs on the
// current line, honouring bold/italic/code/link nesting.
const renderInline = (doc, tokens, opts = {}) => {
  const {
    bold = false,
    italic = false,
    size = 11,
    color = COLORS.text,
  } = opts;

  const pickFont = (b, i) =>
    b && i ? FONT_BOLD_ITALIC : b ? FONT_BOLD : i ? FONT_ITALIC : FONT;

  const list = Array.isArray(tokens) ? tokens : [];
  list.forEach((tok, idx) => {
    const last = idx === list.length - 1;
    switch (tok.type) {
      case "strong":
        renderInline(doc, tok.tokens, { ...opts, bold: true });
        break;
      case "em":
        renderInline(doc, tok.tokens, { ...opts, italic: true });
        break;
      case "codespan":
        doc
          .font(FONT_MONO)
          .fontSize(size - 0.5)
          .fillColor(COLORS.codeText)
          .text(stripUnsupported(tok.text), { continued: !last });
        doc.font(pickFont(bold, italic)).fontSize(size).fillColor(color);
        break;
      case "link":
        doc
          .font(pickFont(bold, italic))
          .fontSize(size)
          .fillColor(COLORS.link)
          .text(stripUnsupported(tok.text || tok.href), {
            continued: !last,
            link: tok.href,
            underline: true,
          });
        doc.fillColor(color).underline = false;
        break;
      case "br":
        doc.text("", { continued: false });
        break;
      case "escape":
      case "text":
      default:
        doc
          .font(pickFont(bold, italic))
          .fontSize(size)
          .fillColor(color)
          .text(stripUnsupported(tok.text ?? tok.raw ?? ""), {
            continued: !last,
          });
        break;
    }
  });
  // Ensure the line is flushed if nothing set continued:false at the end.
  if (list.length === 0) doc.text("", { continued: false });
};

const addHeading = (doc, token) => {
  const size = HEADING_SIZES[token.depth] || 12;
  doc.moveDown(token.depth <= 2 ? 0.8 : 0.5);
  const startY = doc.y;
  doc.font(FONT_BOLD).fontSize(size).fillColor(COLORS.heading);
  renderInline(doc, token.tokens, {
    bold: true,
    size,
    color: COLORS.heading,
  });
  // Underline rule beneath H1/H2 for visual structure.
  if (token.depth <= 2) {
    doc
      .moveTo(doc.page.margins.left, doc.y + 2)
      .lineTo(doc.page.width - doc.page.margins.right, doc.y + 2)
      .strokeColor(COLORS.rule)
      .lineWidth(token.depth === 1 ? 1.2 : 0.6)
      .stroke();
    doc.moveDown(0.4);
  }
  doc.moveDown(0.2);
  void startY;
};

const addParagraph = (doc, token) => {
  doc.font(FONT).fontSize(11).fillColor(COLORS.text);
  renderInline(doc, token.tokens, { size: 11, color: COLORS.text });
  doc.moveDown(0.5);
};

const addList = (doc, token, depth = 0) => {
  const indent = 16 + depth * 14;
  token.items.forEach((item, i) => {
    const bullet = token.ordered ? `${(token.start || 1) + i}.` : "•";
    const x = doc.page.margins.left + indent;
    const y = doc.y;
    doc.font(FONT).fontSize(11).fillColor(COLORS.accent).text(bullet, x - 12, y, {
      width: 12,
      continued: false,
    });
    doc.fillColor(COLORS.text);
    // Render the item's inline content, indented to the right of the bullet.
    doc.x = x;
    const inlineTokens =
      item.tokens?.find((t) => t.type === "text")?.tokens ||
      item.tokens?.flatMap((t) => t.tokens || []) ||
      [];
    doc.text("", x, doc.y, { continued: true });
    renderInline(doc, inlineTokens.length ? inlineTokens : [{ type: "text", text: item.text }], {
      size: 11,
      color: COLORS.text,
    });
    doc.moveDown(0.2);
    doc.x = doc.page.margins.left;
    // Nested lists inside the item
    const nested = item.tokens?.filter((t) => t.type === "list") || [];
    nested.forEach((n) => addList(doc, n, depth + 1));
  });
  doc.moveDown(0.4);
};

const addCode = (doc, token) => {
  const text = stripUnsupported(token.text || "");
  const lines = text.split("\n");
  const padding = 8;
  const fontSize = 9.5;
  doc.font(FONT_MONO).fontSize(fontSize);
  const lineHeight = doc.currentLineHeight();
  const boxHeight = lines.length * lineHeight + padding * 2;
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  // Page break if the block doesn't fit.
  if (doc.y + boxHeight > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
  }
  const top = doc.y;
  doc.rect(left, top, width, boxHeight).fill(COLORS.codeBg);
  doc.fillColor(COLORS.codeText).font(FONT_MONO).fontSize(fontSize);
  doc.text(text, left + padding, top + padding, {
    width: width - padding * 2,
    lineBreak: true,
  });
  doc.y = top + boxHeight;
  doc.moveDown(0.5);
  doc.fillColor(COLORS.text);
};

const addBlockquote = (doc, token) => {
  const left = doc.page.margins.left;
  const top = doc.y;
  doc.font(FONT_ITALIC).fontSize(11).fillColor(COLORS.muted);
  doc.x = left + 14;
  token.tokens?.forEach((t) => {
    if (t.type === "paragraph") {
      renderInline(doc, t.tokens, { italic: true, size: 11, color: COLORS.muted });
      doc.moveDown(0.3);
    }
  });
  const bottom = doc.y;
  doc
    .moveTo(left + 3, top)
    .lineTo(left + 3, bottom)
    .strokeColor(COLORS.accent)
    .lineWidth(2)
    .stroke();
  doc.x = left;
  doc.moveDown(0.3);
  doc.fillColor(COLORS.text);
};

const addTable = (doc, token) => {
  const left = doc.page.margins.left;
  const totalWidth =
    doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const cols = token.header.length || 1;
  const colWidth = totalWidth / cols;
  const padding = 5;

  const drawRow = (cells, isHeader) => {
    doc
      .font(isHeader ? FONT_BOLD : FONT)
      .fontSize(9.5)
      .fillColor(COLORS.text);
    // Measure tallest cell to size the row.
    const heights = cells.map((c) =>
      doc.heightOfString(stripUnsupported(c.text || ""), {
        width: colWidth - padding * 2,
      })
    );
    const rowHeight = Math.max(...heights, 12) + padding * 2;
    if (doc.y + rowHeight > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    }
    const top = doc.y;
    if (isHeader) {
      doc.rect(left, top, totalWidth, rowHeight).fill(COLORS.tableHeaderBg);
      doc.fillColor(COLORS.heading);
    }
    cells.forEach((cell, i) => {
      const x = left + i * colWidth;
      doc
        .font(isHeader ? FONT_BOLD : FONT)
        .fontSize(9.5)
        .fillColor(isHeader ? COLORS.heading : COLORS.text)
        .text(stripUnsupported(cell.text || ""), x + padding, top + padding, {
          width: colWidth - padding * 2,
        });
    });
    // Cell borders
    doc.strokeColor(COLORS.rule).lineWidth(0.5);
    for (let i = 0; i <= cols; i++) {
      doc
        .moveTo(left + i * colWidth, top)
        .lineTo(left + i * colWidth, top + rowHeight)
        .stroke();
    }
    doc.moveTo(left, top).lineTo(left + totalWidth, top).stroke();
    doc
      .moveTo(left, top + rowHeight)
      .lineTo(left + totalWidth, top + rowHeight)
      .stroke();
    doc.y = top + rowHeight;
    doc.fillColor(COLORS.text);
  };

  drawRow(token.header, true);
  token.rows.forEach((row) => drawRow(row, false));
  doc.moveDown(0.5);
};

const addHr = (doc) => {
  doc.moveDown(0.3);
  doc
    .moveTo(doc.page.margins.left, doc.y)
    .lineTo(doc.page.width - doc.page.margins.right, doc.y)
    .strokeColor(COLORS.rule)
    .lineWidth(0.8)
    .stroke();
  doc.moveDown(0.5);
};

// Build a PDF Buffer from a Markdown string. `meta` adds an optional footer.
export const markdownToPdfBuffer = ({ title, markdown, meta = {} }) =>
  new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margins: { top: 56, bottom: 56, left: 56, right: 56 },
        info: { Title: stripUnsupported(title || "Study Notes") },
      });

      const chunks = [];
      doc.on("data", (c) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      // Document title block
      doc
        .font(FONT_BOLD)
        .fontSize(24)
        .fillColor(COLORS.heading)
        .text(stripUnsupported(title || "Study Notes"));
      if (meta.subtitle) {
        doc
          .font(FONT)
          .fontSize(10)
          .fillColor(COLORS.muted)
          .text(stripUnsupported(meta.subtitle));
      }
      doc
        .moveTo(doc.page.margins.left, doc.y + 4)
        .lineTo(doc.page.width - doc.page.margins.right, doc.y + 4)
        .strokeColor(COLORS.accent)
        .lineWidth(1.5)
        .stroke();
      doc.moveDown(0.8);

      // The title token already renders the H1; skip a duplicate leading H1
      // that matches the title.
      const tokens = marked.lexer(markdown || "");
      let skippedLeadingH1 = false;

      tokens.forEach((token) => {
        switch (token.type) {
          case "heading":
            if (
              !skippedLeadingH1 &&
              token.depth === 1 &&
              stripUnsupported(token.text).trim().toLowerCase() ===
                stripUnsupported(title || "").trim().toLowerCase()
            ) {
              skippedLeadingH1 = true;
              return;
            }
            addHeading(doc, token);
            break;
          case "paragraph":
            addParagraph(doc, token);
            break;
          case "list":
            addList(doc, token);
            break;
          case "code":
            addCode(doc, token);
            break;
          case "blockquote":
            addBlockquote(doc, token);
            break;
          case "table":
            addTable(doc, token);
            break;
          case "hr":
            addHr(doc);
            break;
          case "space":
            break;
          default:
            if (token.text) {
              doc
                .font(FONT)
                .fontSize(11)
                .fillColor(COLORS.text)
                .text(stripUnsupported(token.text));
              doc.moveDown(0.3);
            }
        }
      });

      // Footer with generation metadata
      if (meta.footer) {
        doc.moveDown(1);
        doc
          .font(FONT_ITALIC)
          .fontSize(8)
          .fillColor(COLORS.muted)
          .text(stripUnsupported(meta.footer), {
            align: "center",
          });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
