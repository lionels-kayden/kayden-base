import type { NoteWithDetails, NotebookWithNotesCount } from "@/types/database.types";
import { normalizeVietnameseText } from "./second-brain-utils";

function yamlEscapeString(val: string): string {
  return `"${(val || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ")}"`;
}

function sanitizeArchiveSegment(input: string, fallback = "note"): string {
  const ascii = normalizeVietnameseText(input || "")
    .replace(/[^a-z0-9\-_ ]+/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 64);
  return ascii || fallback;
}

export function serializeNoteToObsidianMarkdown(
  note: NoteWithDetails,
  notebookName?: string
): string {
  const frontmatter: string[] = [
    "---",
    `title: ${yamlEscapeString(note.title || "Untitled Note")}`,
  ];
  if (notebookName) {
    frontmatter.push(`notebook: ${yamlEscapeString(notebookName)}`);
  }
  if (note.note_type) {
    frontmatter.push(`type: ${note.note_type}`);
  }
  if (note.tags && note.tags.length > 0) {
    frontmatter.push("tags:");
    for (const tag of note.tags) {
      frontmatter.push(`  - ${yamlEscapeString(tag)}`);
    }
  }
  if (note.is_pinned) frontmatter.push("pinned: true");
  if (note.is_archived) frontmatter.push("archived: true");
  if (note.source_url) frontmatter.push(`source: ${yamlEscapeString(note.source_url)}`);
  if (note.created_at) frontmatter.push(`created: ${note.created_at}`);
  if (note.updated_at) frontmatter.push(`updated: ${note.updated_at}`);
  frontmatter.push("---", "");

  return `${frontmatter.join("\n")}${note.content || ""}\n`;
}

// Precompute CRC-32 lookup table
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Pure TypeScript PKZIP Store (method 0) builder with UTF-8 flag (bit 11) and valid CRC-32.
 */
export function buildStoredZip(
  entries: Array<{ name: string; content: string | Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes =
      typeof entry.content === "string" ? encoder.encode(entry.content) : entry.content;
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true); // Local header signature
    lfhView.setUint16(4, 20, true); // Version needed 2.0
    lfhView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lfhView.setUint16(8, 0, true); // Method 0: Store
    lfhView.setUint16(10, 0, true); // Mod time
    lfhView.setUint16(12, 0x5421, true); // Mod date
    lfhView.setUint32(14, crc, true);
    lfhView.setUint32(18, size, true);
    lfhView.setUint32(22, size, true);
    lfhView.setUint16(26, nameBytes.length, true);
    lfhView.setUint16(28, 0, true); // Extra field length
    lfh.set(nameBytes, 30);

    localParts.push(lfh, dataBytes);

    // Central Directory File Header (46 bytes + filename)
    const cdfh = new Uint8Array(46 + nameBytes.length);
    const cdView = new DataView(cdfh.buffer);
    cdView.setUint32(0, 0x02014b50, true); // Central header signature
    cdView.setUint16(4, 20, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(8, 0x0800, true); // UTF-8 flag
    cdView.setUint16(10, 0, true); // Method 0: Store
    cdView.setUint16(12, 0, true);
    cdView.setUint16(14, 0x5421, true);
    cdView.setUint32(16, crc, true);
    cdView.setUint32(20, size, true);
    cdView.setUint32(24, size, true);
    cdView.setUint16(28, nameBytes.length, true);
    cdView.setUint16(30, 0, true);
    cdView.setUint16(32, 0, true);
    cdView.setUint16(34, 0, true);
    cdView.setUint16(36, 0, true);
    cdView.setUint32(38, 0, true);
    cdView.setUint32(42, offset, true);
    cdfh.set(nameBytes, 46);

    centralParts.push(cdfh);
    offset += lfh.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  return archive;
}

export function buildObsidianZipBytes(
  notes: NoteWithDetails[],
  notebooks: NotebookWithNotesCount[]
): Uint8Array {
  const nbMap = new Map(notebooks.map((nb) => [nb.id, nb.name]));
  const usedPaths = new Set<string>();
  const files: Array<{ name: string; content: string }> = [];

  for (const note of notes) {
    const folder = note.is_archived
      ? "Da-Luu-Tru"
      : note.notebook_id && nbMap.has(note.notebook_id)
        ? sanitizeArchiveSegment(nbMap.get(note.notebook_id)!, "So-Tay")
        : "Inbox";
    const baseName = sanitizeArchiveSegment(note.title, "ghi-chu");
    let candidate = `${folder}/${baseName}.md`;
    let n = 2;
    while (usedPaths.has(candidate)) {
      candidate = `${folder}/${baseName}-${n}.md`;
      n++;
    }
    usedPaths.add(candidate);
    files.push({
      name: candidate,
      content: serializeNoteToObsidianMarkdown(
        note,
        note.notebook_id ? nbMap.get(note.notebook_id) : undefined
      ),
    });
  }

  return buildStoredZip(files);
}

export function exportNotesAsObsidianZip(
  notes: NoteWithDetails[],
  notebooks: NotebookWithNotesCount[]
): void {
  const bytes = buildObsidianZipBytes(notes, notebooks);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const today = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `second-brain-obsidian-${today}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(text: string): string {
  return (text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildPrintableNoteHtml(params: {
  title: string;
  sanitizedBodyHtml?: string;
  rawMarkdownFallback: string;
  tags: string[];
  updatedAt?: string;
}): string {
  const safeTitle = escapeHtml(params.title || "Second Brain Note");
  const tagsHtml = params.tags
    .map((t) => `<span class="tag">#${escapeHtml(t)}</span>`)
    .join(" ");
  const dateText = escapeHtml(params.updatedAt || new Date().toLocaleDateString("vi-VN"));
  const body =
    params.sanitizedBodyHtml && params.sanitizedBodyHtml.trim()
      ? params.sanitizedBodyHtml
      : `<pre class="plain-md">${escapeHtml(params.rawMarkdownFallback)}</pre>`;

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>${safeTitle}</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; line-height: 1.65; max-width: 780px; margin: 0 auto; padding: 8px; }
  h1 { font-size: 22px; font-weight: 800; margin: 0 0 8px; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px; }
  .meta { font-size: 12px; color: #6b7280; margin-bottom: 18px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .tag { background: #f3f4f6; border: 1px solid #e5e7eb; border-radius: 4px; padding: 1px 6px; font-size: 11px; color: #374151; }
  pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: #f3f4f6; border-radius: 4px; }
  pre { padding: 10px 12px; overflow-x: auto; white-space: pre-wrap; }
  .plain-md { background: #fff; border: none; padding: 0; font-family: inherit; font-size: 14px; }
  blockquote { border-left: 3px solid #6366f1; margin: 10px 0; padding: 4px 12px; color: #4b5563; background: #f9fafb; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 13px; }
  th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; }
  th { background: #f3f4f6; font-weight: 600; }
  a { color: #2563eb; text-decoration: underline; }
</style>
</head>
<body>
  <h1>${safeTitle}</h1>
  <div class="meta">
    <span>Cập nhật: ${dateText}</span>
    ${tagsHtml}
  </div>
  <div class="content">${body}</div>
</body>
</html>`;
}

export function printNoteToPdf(params: {
  title: string;
  sanitizedBodyHtml?: string;
  rawMarkdownFallback: string;
  tags: string[];
  updatedAt?: string;
}): void {
  if (typeof document === "undefined") return;
  const html = buildPrintableNoteHtml(params);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    setTimeout(() => {
      iframe.parentNode?.removeChild(iframe);
    }, 500);
  };

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        return;
      }
      win.onafterprint = cleanup;
      win.focus();
      win.print();
    } finally {
      setTimeout(cleanup, 3000);
    }
  };
  iframe.srcdoc = html;
}
