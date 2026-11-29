/**
 * Export a whole conversation as Word (.docx) or PDF.
 * Both libraries are loaded on click only, so they don't grow the main bundle.
 */
import type { ChatMessage } from "@/types/chat";

interface ExportInput {
  title: string;
  modelName: string;
  messages: ChatMessage[];
}

const safeName = (s: string) => (s || "chat").replace(/[^\w\- ]+/g, "_").trim().slice(0, 60) || "chat";
const stamp = () => new Date().toISOString().slice(0, 10);
const whenOf = (m: ChatMessage) => {
  const d = new Date(m.createdAt || m.timestamp || Date.now());
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
};

function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Markdown → simple blocks (shared by both exporters) ──────────────────────
type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "para"; text: string }
  | { kind: "bullet"; text: string; ordered: boolean }
  | { kind: "code"; lang: string; text: string }
  | { kind: "table"; rows: string[][] };

/** A ```chart block exports as its title + a data table (documents can't hold the live chart). */
function chartAsTable(json: string): Block[] | null {
  try {
    const c = JSON.parse(json) as { title?: string; xKey?: string; series?: { key: string; label?: string }[]; data?: Record<string, unknown>[] };
    if (!Array.isArray(c.data) || c.data.length === 0) return null;
    const xKey = c.xKey || Object.keys(c.data[0])[0];
    const series: { key: string; label?: string }[] = c.series?.length ? c.series : Object.keys(c.data[0]).filter(k => k !== xKey).map(key => ({ key }));
    const rows = [[xKey, ...series.map(s => s.label || s.key)], ...c.data.map(d => [String(d[xKey] ?? ""), ...series.map(s => String(d[s.key] ?? ""))])];
    return [{ kind: "para", text: `**Chart: ${c.title || "data"}**` }, { kind: "table", rows }];
  } catch {
    return null;
  }
}

function toBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ kind: "para", text: para.join(" ") }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^```(\w*)/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) body.push(lines[i]);
      const chart = fence[1] === "chart" ? chartAsTable(body.join("\n")) : null;
      if (chart) out.push(...chart);
      else out.push({ kind: "code", lang: fence[1], text: body.join("\n") });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush();
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) {
        if (/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) continue;           // separator row
        rows.push(lines[i].trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|")));
      }
      i--;
      out.push({ kind: "table", rows });
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { flush(); out.push({ kind: "heading", level: h[1].length, text: h[2] }); continue; }
    const b = /^\s*([-*+]|\d+\.)\s+(.*)$/.exec(line);
    if (b) { flush(); out.push({ kind: "bullet", text: b[2], ordered: /\d/.test(b[1]) }); continue; }
    if (!line.trim()) { flush(); continue; }
    para.push(line.trim());
  }
  flush();
  return out;
}

/** "**bold** and `code`" → runs */
function inlineRuns(text: string): { text: string; bold?: boolean; code?: boolean; italic?: boolean }[] {
  const runs: { text: string; bold?: boolean; code?: boolean; italic?: boolean }[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) runs.push({ text: text.slice(last, m.index) });
    const t = m[0];
    if (t.startsWith("**")) runs.push({ text: t.slice(2, -2), bold: true });
    else if (t.startsWith("`")) runs.push({ text: t.slice(1, -1), code: true });
    else if (t.startsWith("[")) runs.push({ text: t.replace(/^\[([^\]]+)\]\(([^)]+)\)$/, "$1 ($2)") });
    else runs.push({ text: t.slice(1, -1), italic: true });
    last = m.index! + t.length;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs;
}

// ── Word ─────────────────────────────────────────────────────────────────────
export async function exportChatAsWord({ title, modelName, messages }: ExportInput) {
  const d = await import("docx");
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle } = d;
  const headingFor = (l: number) => [HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4][Math.min(2, Math.max(0, l - 1))];
  const runs = (text: string) => inlineRuns(text).map(r => new TextRun({
    text: r.text, bold: r.bold, italics: r.italic, font: r.code ? "Consolas" : undefined, size: r.code ? 19 : undefined,
  }));

  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title || "Chat")] }),
    new Paragraph({ children: [new TextRun({ text: `Model: ${modelName} · Exported ${new Date().toLocaleString()}`, color: "666666", size: 18 })] }),
  ];

  for (const m of messages) {
    children.push(new Paragraph({
      heading: HeadingLevel.HEADING_1, spacing: { before: 300 },
      children: [new TextRun(m.role === "user" ? "You" : modelName), new TextRun({ text: `   ${whenOf(m)}`, size: 18, color: "888888" })],
    }));
    for (const b of toBlocks(m.content || "")) {
      if (b.kind === "heading") children.push(new Paragraph({ heading: headingFor(b.level), children: runs(b.text) }));
      else if (b.kind === "para") children.push(new Paragraph({ children: runs(b.text), spacing: { after: 120 } }));
      else if (b.kind === "bullet") children.push(new Paragraph({ children: runs(b.text), bullet: { level: 0 } }));
      else if (b.kind === "code") {
        for (const line of (b.text || " ").split("\n")) {
          children.push(new Paragraph({
            shading: { type: ShadingType.CLEAR, fill: "F3F4F6", color: "auto" },
            spacing: { after: 0 },
            children: [new TextRun({ text: line || " ", font: "Consolas", size: 18 })],
          }));
        }
        children.push(new Paragraph({ children: [] }));
      } else if (b.kind === "table" && b.rows.length) {
        const width = Math.max(...b.rows.map(r => r.length));
        children.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: b.rows.map((r, ri) => new TableRow({
            tableHeader: ri === 0,
            children: Array.from({ length: width }, (_, ci) => new TableCell({
              shading: ri === 0 ? { type: ShadingType.CLEAR, fill: "E5E7EB", color: "auto" } : undefined,
              borders: { top: { style: BorderStyle.SINGLE, size: 1, color: "D1D5DB" }, bottom: { style: BorderStyle.SINGLE, size: 1, color: "D1D5DB" }, left: { style: BorderStyle.SINGLE, size: 1, color: "D1D5DB" }, right: { style: BorderStyle.SINGLE, size: 1, color: "D1D5DB" } },
              children: [new Paragraph({ children: [new TextRun({ text: r[ci] ?? "", bold: ri === 0, size: 18 })] })],
            })),
          })),
        }));
        children.push(new Paragraph({ children: [] }));
      }
    }
  }

  const doc = new Document({
    creator: "AnswerThink Enterprise AI Hub",
    title: title || "Chat",
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ children }],
  });
  save(await Packer.toBlob(doc), `${safeName(title)}-${stamp()}.docx`);
}

// ── PDF ──────────────────────────────────────────────────────────────────────
/** jsPDF's built-in fonts are Latin-1 only; strip what would corrupt the output. */
const keepLatin1 = (ch: string) => { const c = ch.charCodeAt(0); return c === 9 || c === 10 || c === 13 || (c >= 32 && c <= 255); };
const latin1 = (s: string) => Array.from(
  s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...")
).filter(keepLatin1).join("");
const plain = (s: string) => inlineRuns(s).map(r => r.text).join("");

export async function exportChatAsPdf({ title, modelName, messages }: ExportInput) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF();
  const W = 182, BOTTOM = 280;
  let y = 20;
  const need = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = 20; } };
  const text = (t: string, size = 10, style: "normal" | "bold" = "normal", color = 0, font = "helvetica") => {
    doc.setFont(font, style); doc.setFontSize(size); doc.setTextColor(color);
    for (const line of doc.splitTextToSize(latin1(t), W) as string[]) { need(size * 0.5); doc.text(line, 14, y); y += size * 0.5 + 1; }
  };

  text(title || "Chat", 16, "bold");
  text(`Model: ${modelName} | Exported ${new Date().toLocaleString()}`, 9, "normal", 110);
  y += 4;

  for (const m of messages) {
    need(14);
    y += 2;
    text(`${m.role === "user" ? "You" : modelName}   ${whenOf(m)}`, 11, "bold", m.role === "user" ? 30 : 0);
    for (const b of toBlocks(m.content || "")) {
      if (b.kind === "heading") text(plain(b.text), 12 - Math.min(2, b.level - 1), "bold");
      else if (b.kind === "para") text(plain(b.text));
      else if (b.kind === "bullet") text(`  • ${plain(b.text)}`);
      else if (b.kind === "code") {
        autoTable(doc, {
          startY: y, body: [[latin1(b.text || " ")]], theme: "plain",
          styles: { font: "courier", fontSize: 8, fillColor: [243, 244, 246], cellPadding: 3 },
          margin: { left: 14, right: 14 },
        });
        y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 4;
      } else if (b.kind === "table" && b.rows.length) {
        autoTable(doc, {
          startY: y, head: [b.rows[0].map(c => latin1(plain(c)))], body: b.rows.slice(1).map(r => r.map(c => latin1(plain(c)))),
          styles: { fontSize: 8 }, headStyles: { fillColor: [229, 231, 235], textColor: 20 }, margin: { left: 14, right: 14 },
        });
        y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 4;
      }
      y += 1;
    }
    y += 3;
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(150);
    doc.text(`Generated by AnswerThink Enterprise AI Hub | Page ${i} of ${pages}`, 14, 290);
  }
  doc.save(`${safeName(title)}-${stamp()}.pdf`);
}
