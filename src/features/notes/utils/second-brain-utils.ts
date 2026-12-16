import type {
  NoteType,
  NoteWithDetails,
  NotebookWithNotesCount,
} from "@/types/database.types";

export interface SearchSnippetResult {
  matched: boolean;
  score: number;
  snippet: string;
  highlightTerm: string;
}

export interface OutlineHeading {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  lineIndex: number;
}

export interface RelatedNoteSuggestion {
  note: NoteWithDetails;
  reasons: string[];
  score: number;
}

export type NoteTemplateId =
  | "blank"
  | "daily_journal"
  | "meeting_note"
  | "book_summary"
  | "tech_spec"
  | "weekly_review";

export interface NoteTemplateDefinition {
  id: NoteTemplateId;
  name: string;
  description: string;
  icon: string;
  note_type: NoteType;
  defaultTags: string[];
}

export interface GraphNode {
  id: string;
  label: string;
  kind: "note" | "tag";
  color: string;
  degree: number;
  x: number;
  y: number;
  noteId?: string;
  isPinned?: boolean;
  noteType?: NoteType;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: "wikilink" | "tag" | "notebook";
}

export interface KnowledgeGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

const STOP_WORDS = new Set([
  "va",
  "cua",
  "cho",
  "voi",
  "trong",
  "nhung",
  "cac",
  "mot",
  "nay",
  "khi",
  "nhu",
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "ghi",
  "chu",
  "ngay",
  "bai",
]);

/**
 * Validate and normalize external http/https URLs safely.
 */
export function getSafeHttpUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Lowercase and strip Vietnamese diacritics (including đ -> d) for fast accent-insensitive matching.
 */
export function normalizeVietnameseText(input: string): string {
  if (!input) return "";
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase();
}

function stripMarkdownSyntax(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\[\[([^\]\n]+)\]\]/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>=#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Diacritic-insensitive search across title, tags, and content, returning relevance score + context snippet.
 */
export function findSearchSnippet(
  note: Pick<NoteWithDetails, "title" | "content" | "excerpt" | "tags">,
  query: string
): SearchSnippetResult {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return {
      matched: true,
      score: 0,
      snippet: note.excerpt || stripMarkdownSyntax(note.content).slice(0, 120),
      highlightTerm: "",
    };
  }

  const normQuery = normalizeVietnameseText(cleanQuery);
  const tokens = normQuery
    .split(/\s+/)
    .map((t) => t.replace(/^#/, ""))
    .filter((t) => t.length > 0);

  if (tokens.length === 0) {
    return {
      matched: true,
      score: 0,
      snippet: note.excerpt || stripMarkdownSyntax(note.content).slice(0, 120),
      highlightTerm: "",
    };
  }

  const normTitle = normalizeVietnameseText(note.title || "");
  const normTags = (note.tags || []).map((t) => normalizeVietnameseText(t));
  const plainContent = stripMarkdownSyntax(note.content || "");
  const normContent = normalizeVietnameseText(plainContent);

  let score = 0;
  let matchedTokenCount = 0;

  for (const tok of tokens) {
    let tokMatched = false;
    if (normTitle.includes(tok)) {
      score += 5;
      tokMatched = true;
    }
    if (normTags.some((tag) => tag.includes(tok))) {
      score += 4;
      tokMatched = true;
    }
    if (normContent.includes(tok)) {
      score += 2;
      tokMatched = true;
    }
    if (tokMatched) matchedTokenCount++;
  }

  // Require all multi-word query tokens to match somewhere
  if (matchedTokenCount < tokens.length) {
    return { matched: false, score: 0, snippet: "", highlightTerm: "" };
  }

  // Exact phrase bonus
  if (normTitle.includes(normQuery)) score += 4;
  if (normContent.includes(normQuery)) score += 3;

  // Build snippet centered around earliest match in plainContent
  let bestIdx = normContent.indexOf(normQuery);
  let highlightToken = cleanQuery;

  if (bestIdx === -1) {
    for (const tok of tokens) {
      const idx = normContent.indexOf(tok);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
        highlightToken = tok;
      }
    }
  }

  let snippet = "";
  if (bestIdx >= 0 && plainContent.length > 0) {
    const start = Math.max(0, bestIdx - 38);
    const end = Math.min(plainContent.length, bestIdx + 86);
    const prefix = start > 0 ? "..." : "";
    const suffix = end < plainContent.length ? "..." : "";
    snippet = `${prefix}${plainContent.slice(start, end).trim()}${suffix}`;
  } else {
    snippet = note.excerpt || plainContent.slice(0, 120) || "Trang trắng";
  }

  return {
    matched: true,
    score,
    snippet,
    highlightTerm: highlightToken,
  };
}

export function makeHeadingId(level: 1 | 2 | 3, text: string): string {
  const slug = normalizeVietnameseText(text)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `sb-h${level}-${slug || "section"}`;
}

export function dedupeHeadingId(baseId: string, counts: Map<string, number>): string {
  const nextCount = (counts.get(baseId) || 0) + 1;
  counts.set(baseId, nextCount);
  return nextCount === 1 ? baseId : `${baseId}-${nextCount}`;
}

/**
 * Extract H1/H2/H3 outline headings from Markdown while ignoring fenced code blocks.
 */
export function extractMarkdownOutline(markdown: string): OutlineHeading[] {
  if (!markdown) return [];
  const lines = markdown.split(/\r?\n/);
  const outline: OutlineHeading[] = [];
  const seenIds = new Map<string, number>();
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = line.match(/^(#{1,3})\s+(.+?)\s*#*$/);
    if (!match) continue;

    const level = match[1].length as 1 | 2 | 3;
    const text = match[2].replace(/[*_`~]/g, "").trim();
    if (!text) continue;

    outline.push({
      id: dedupeHeadingId(makeHeadingId(level, text), seenIds),
      level,
      text,
      lineIndex: i,
    });
  }

  return outline;
}

/**
 * Extract unique [[Wiki-link]] targets outside fenced and inline code blocks.
 */
export function extractOutgoingWikiLinks(markdown: string): string[] {
  if (!markdown) return [];
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  const seen = new Set<string>();
  const results: string[] = [];

  for (let idx = 0; idx < segments.length; idx++) {
    if (idx % 2 === 1) continue; // inside code block / inline code
    const regex = /\[\[([^\]\n]+)\]\]/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(segments[idx])) !== null) {
      const clean = m[1].trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        results.push(clean);
      }
    }
  }

  return results;
}

/**
 * Score related notes locally (0-LLM) using shared tags, notebook, project, title keywords, and wiki-links.
 */
export function computeRelatedNotes(
  activeNote: NoteWithDetails,
  allNotes: NoteWithDetails[],
  limit = 4
): RelatedNoteSuggestion[] {
  const activeTags = new Set((activeNote.tags || []).map((t) => normalizeVietnameseText(t)));
  const activeOutgoing = new Set(
    extractOutgoingWikiLinks(activeNote.content).map((t) => t.toLowerCase())
  );
  const activeTitleLower = activeNote.title.trim().toLowerCase();
  const activeTitleWords = new Set(
    normalizeVietnameseText(activeNote.title)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
  );

  const suggestions: RelatedNoteSuggestion[] = [];

  for (const candidate of allNotes) {
    if (candidate.id === activeNote.id || candidate.is_archived) continue;

    let score = 0;
    const reasons: string[] = [];

    // 1. Direct wiki-link or backlink
    const candidateOutgoing = extractOutgoingWikiLinks(candidate.content).map((t) =>
      t.toLowerCase()
    );
    const hasDirectLink =
      activeOutgoing.has(candidate.title.trim().toLowerCase()) ||
      (activeTitleLower.length > 0 && candidateOutgoing.includes(activeTitleLower));
    if (hasDirectLink) {
      score += 4;
      reasons.push("Liên kết trực tiếp");
    }

    // 2. Shared tags
    const sharedTagsCount = (candidate.tags || []).filter((t) =>
      activeTags.has(normalizeVietnameseText(t))
    ).length;
    if (sharedTagsCount > 0) {
      score += sharedTagsCount * 3;
      reasons.push(`${sharedTagsCount} nhãn chung`);
    }

    // 3. Same project
    if (activeNote.project_id && candidate.project_id === activeNote.project_id) {
      score += 3;
      reasons.push("Cùng dự án");
    }

    // 4. Same notebook
    if (activeNote.notebook_id && candidate.notebook_id === activeNote.notebook_id) {
      score += 2;
      reasons.push("Cùng sổ tay");
    }

    // 5. Shared significant title keywords
    const candTitleWords = normalizeVietnameseText(candidate.title)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
    const sharedTitleWords = candTitleWords.filter((w) => activeTitleWords.has(w));
    if (sharedTitleWords.length > 0) {
      score += sharedTitleWords.length * 1.5;
      if (reasons.length === 0) {
        reasons.push("Chủ đề tương đồng");
      }
    }

    if (score > 0) {
      suggestions.push({ note: candidate, reasons, score });
    }
  }

  return suggestions.sort((a, b) => b.score - a.score).slice(0, limit);
}

export const NOTE_TEMPLATES: NoteTemplateDefinition[] = [
  {
    id: "blank",
    name: "Ghi chú trống",
    description: "Trang trắng tối giản để bắt đầu nhanh",
    icon: "📝",
    note_type: "note",
    defaultTags: [],
  },
  {
    id: "daily_journal",
    name: "Nhật ký hàng ngày",
    description: "Top 3 mục tiêu, ghi chép & 3 điều biết ơn",
    icon: "☀️",
    note_type: "daily_journal",
    defaultTags: ["nhat-ky", "daily"],
  },
  {
    id: "meeting_note",
    name: "Biên bản cuộc họp",
    description: "Thành phần, nội dung thảo luận & Action Items",
    icon: "🤝",
    note_type: "meeting_note",
    defaultTags: ["bien-ban-hop", "meeting"],
  },
  {
    id: "book_summary",
    name: "Tóm tắt Sách / Bài viết",
    description: "Luận điểm cốt lõi, trích dẫn hay & hành động",
    icon: "📚",
    note_type: "note",
    defaultTags: ["doc-sach", "tom-tat"],
  },
  {
    id: "tech_spec",
    name: "Ý tưởng & Spec Kỹ thuật",
    description: "Bối cảnh, phương án, trade-offs & checklist",
    icon: "⚙️",
    note_type: "note",
    defaultTags: ["spec", "kien-truc"],
  },
  {
    id: "weekly_review",
    name: "Tổng kết Tuần (Weekly Review)",
    description: "Thành tựu, bài học rút ra & trọng tâm tuần tới",
    icon: "🧭",
    note_type: "note",
    defaultTags: ["weekly-review", "phan-tich"],
  },
];

function formatDdMmYyyy(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatYyyyMmDd(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${yyyy}-${mm}-${dd}`;
}

export function buildNoteFromTemplate(
  templateId: NoteTemplateId,
  referenceDate = new Date()
): {
  title: string;
  content: string;
  note_type: NoteType;
  tags: string[];
  journal_date: string | null;
} {
  const displayDate = formatDdMmYyyy(referenceDate);
  const isoDate = formatYyyyMmDd(referenceDate);

  switch (templateId) {
    case "daily_journal":
      return {
        title: `Nhật ký ngày ${displayDate}`,
        content: `# Nhật ký ngày ${displayDate}\n\n## 🎯 Mục tiêu quan trọng hôm nay (Top 3)\n- [ ] 1. \n- [ ] 2. \n- [ ] 3. \n\n## 📝 Ghi chú làm việc & Suy ngẫm\n\n\n## 🙏 3 Điều biết ơn hôm nay\n1. \n2. \n3. \n\n## 💡 Bài học rút ra\n`,
        note_type: "daily_journal",
        tags: ["nhat-ky", "daily"],
        journal_date: isoDate,
      };
    case "meeting_note":
      return {
        title: `Biên bản họp (${displayDate})`,
        content: `# Biên bản họp (${displayDate})\n\n## 👥 Thành phần & Bối cảnh\n- **Thời gian:** ${displayDate}\n- **Người tham dự:** \n- **Mục tiêu buổi họp:** \n\n## 📌 Nội dung thảo luận chính\n1. \n2. \n\n## ✅ Hành động tiếp theo (Action Items)\n- [ ] \n- [ ] \n\n## 🔗 Liên kết liên quan\n`,
        note_type: "meeting_note",
        tags: ["bien-ban-hop", "meeting"],
        journal_date: null,
      };
    case "book_summary":
      return {
        title: `Tóm tắt sách: ...`,
        content: `# Tóm tắt sách: [Tên sách / Tác giả]\n\n> ⭐ **Đánh giá:** /5 • **Chủ đề:** \n\n## 💡 Tóm tắt trong 3 câu\n- \n\n## 📌 Những ý tưởng cốt lõi (Key Takeaways)\n1. **Ý chính 1:** \n2. **Ý chính 2:** \n3. **Ý chính 3:** \n\n## ✍️ Trích dẫn tâm đắc\n> "..."\n\n## 🚀 Hành động áp dụng\n- [ ] \n`,
        note_type: "note",
        tags: ["doc-sach", "tom-tat"],
        journal_date: null,
      };
    case "tech_spec":
      return {
        title: `Spec kỹ thuật: ...`,
        content: `# Spec kỹ thuật: [Tên tính năng / Hệ thống]\n\n## 🎯 Bối cảnh & Vấn đề cần giải quyết\n\n\n## 🏗️ Kiến trúc & Phương án đề xuất\n- **Thành phần chính:** \n- **Trade-offs / Rủi ro:** \n\n## 📋 Checklist triển khai\n- [ ] Thiết kế luồng dữ liệu\n- [ ] Viết test kiểm chứng\n- [ ] Review bảo mật & hiệu năng\n`,
        note_type: "note",
        tags: ["spec", "kien-truc"],
        journal_date: null,
      };
    case "weekly_review":
      return {
        title: `Tổng kết tuần (${displayDate})`,
        content: `# Tổng kết tuần (${displayDate})\n\n## 🏆 3 Thành tựu nổi bật trong tuần\n1. \n2. \n3. \n\n## 🔍 Điều cần cải thiện / Điểm nghẽn\n- \n\n## 🎯 Trọng tâm tuần tiếp theo\n- [ ] \n- [ ] \n- [ ] \n`,
        note_type: "note",
        tags: ["weekly-review", "phan-tich"],
        journal_date: null,
      };
    case "blank":
    default:
      return {
        title: "Ghi chú không tiêu đề",
        content: "# Ghi chú mới\n\nBắt đầu ghi lại ý tưởng của bạn tại đây...",
        note_type: "note",
        tags: [],
        journal_date: null,
      };
  }
}

export function exportNoteAsMarkdown(note: NoteWithDetails): string {
  const lines: string[] = [];
  if (note.tags && note.tags.length > 0) {
    lines.push(`<!-- Tags: ${note.tags.map((t) => `#${t}`).join(" ")} -->`);
  }
  if (note.source_url) {
    lines.push(`<!-- Source: ${note.source_url} -->`);
  }
  if (lines.length > 0) {
    lines.push("");
  }
  const hasH1 = /^#\s+/m.test(note.content || "");
  if (!hasH1 && note.title) {
    lines.push(`# ${note.title}`, "");
  }
  lines.push(note.content || "");
  return lines.join("\n");
}

export function parseImportedMarkdown(
  fileName: string,
  rawText: string
): { title: string; content: string; tags: string[] } {
  let cleaned = (rawText || "").replace(/\r\n/g, "\n").trim();
  const tagSet = new Set<string>();
  let frontmatterTitle = "";

  // Parse optional YAML frontmatter (Obsidian compatibility)
  const fmMatch = /^---\n([\s\S]*?)\n---\n?/.exec(cleaned);
  if (fmMatch) {
    const yamlBlock = fmMatch[1];
    cleaned = cleaned.slice(fmMatch[0].length).trim();

    const titleLine = /^title:\s*["']?(.+?)["']?\s*$/m.exec(yamlBlock);
    if (titleLine?.[1]) {
      frontmatterTitle = titleLine[1].trim();
    }

    // Inline tags: [a, b]
    const inlineTags = /^tags:\s*\[([^\]]*)\]/m.exec(yamlBlock);
    if (inlineTags?.[1]) {
      inlineTags[1].split(",").forEach((t) => {
        const cleanTag = t.replace(/["'#]/g, "").trim().toLowerCase();
        if (cleanTag.length >= 2) tagSet.add(cleanTag);
      });
    }

    // Multiline YAML tags list
    const listTagsBlock = /^tags:\s*\n((?:\s+-\s+.+\n?)+)/m.exec(yamlBlock);
    if (listTagsBlock?.[1]) {
      listTagsBlock[1].split("\n").forEach((line) => {
        const cleanTag = line.replace(/^\s*-\s*/, "").replace(/["'#]/g, "").trim().toLowerCase();
        if (cleanTag.length >= 2) tagSet.add(cleanTag);
      });
    }
  }

  const h1Match = cleaned.match(/^#\s+(.+)$/m);
  const fallbackTitle = fileName.replace(/\.(md|markdown|txt)$/i, "").trim() || "Ghi chú đã nhập";
  const title = (frontmatterTitle || h1Match?.[1] || fallbackTitle).slice(0, 180).trim();

  const tagRegex = /(?:^|\s)#([a-zA-Z0-9_-]{2,32})\b/g;
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(cleaned)) !== null) {
    tagSet.add(m[1].toLowerCase());
  }

  return {
    title,
    content: cleaned || `# ${title}\n`,
    tags: Array.from(tagSet).slice(0, 8),
  };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Build deterministic 2D Knowledge Graph nodes & edges (no Math.random(), SSR-safe).
 */
export function buildKnowledgeGraphData(
  notes: NoteWithDetails[],
  notebooks: NotebookWithNotesCount[],
  options: { includeTags: boolean; includeOrphans: boolean } = {
    includeTags: true,
    includeOrphans: true,
  }
): KnowledgeGraphData {
  const WIDTH = 800;
  const HEIGHT = 560;
  const CX = WIDTH / 2;
  const CY = HEIGHT / 2;

  const notebookColorMap = new Map<string, string>();
  for (const nb of notebooks) {
    notebookColorMap.set(nb.id, nb.color || "#6366f1");
  }

  const activeNotes = notes.filter((n) => !n.is_archived);
  const titleToNodeId = new Map<string, string>();
  for (const n of activeNotes) {
    if (n.title.trim()) {
      titleToNodeId.set(n.title.trim().toLowerCase(), `note:${n.id}`);
    }
  }

  const rawNodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const edgeSeen = new Set<string>();

  const addEdge = (a: string, b: string, kind: GraphEdge["kind"]) => {
    if (a === b) return;
    const pairKey = a < b ? `${kind}:${a}->${b}` : `${kind}:${b}->${a}`;
    if (edgeSeen.has(pairKey)) return;
    edgeSeen.add(pairKey);
    edges.push({ source: a, target: b, kind });
  };

  for (const n of activeNotes) {
    const nodeId = `note:${n.id}`;
    const nbColor = n.notebook_id
      ? notebookColorMap.get(n.notebook_id) || "#3b82f6"
      : n.note_type === "daily_journal"
      ? "#f59e0b"
      : n.note_type === "web_clip"
      ? "#14b8a6"
      : "#6366f1";

    rawNodes.set(nodeId, {
      id: nodeId,
      label: n.title || "Không tiêu đề",
      kind: "note",
      color: nbColor,
      degree: 0,
      x: CX,
      y: CY,
      noteId: n.id,
      isPinned: n.is_pinned,
      noteType: n.note_type,
    });
  }

  // 1. Wiki-link edges
  for (const n of activeNotes) {
    const sourceId = `note:${n.id}`;
    const links = extractOutgoingWikiLinks(n.content);
    for (const targetTitle of links) {
      const targetNodeId = titleToNodeId.get(targetTitle.toLowerCase());
      if (targetNodeId) {
        addEdge(sourceId, targetNodeId, "wikilink");
      }
    }
  }

  // 2. Shared notebook subtle connections (chain within notebook when small)
  const notesByNotebook = new Map<string, string[]>();
  for (const n of activeNotes) {
    if (!n.notebook_id) continue;
    const list = notesByNotebook.get(n.notebook_id) || [];
    list.push(`note:${n.id}`);
    notesByNotebook.set(n.notebook_id, list);
  }
  for (const list of notesByNotebook.values()) {
    if (list.length >= 2) {
      for (let i = 0; i < list.length - 1; i++) {
        addEdge(list[i], list[i + 1], "notebook");
      }
    }
  }

  // 3. Tag hub nodes & edges
  if (options.includeTags) {
    const tagNotes = new Map<string, string[]>();
    for (const n of activeNotes) {
      for (const t of n.tags || []) {
        const clean = t.trim().toLowerCase();
        if (!clean) continue;
        const list = tagNotes.get(clean) || [];
        list.push(`note:${n.id}`);
        tagNotes.set(clean, list);
      }
    }

    for (const [tag, noteIds] of tagNotes.entries()) {
      // Only promote tags that connect 2+ notes or keep singletons if sparse graph
      if (noteIds.length < 2 && activeNotes.length > 4) continue;
      const tagId = `tag:${tag}`;
      rawNodes.set(tagId, {
        id: tagId,
        label: `#${tag}`,
        kind: "tag",
        color: "#8b5cf6",
        degree: 0,
        x: CX,
        y: CY,
      });
      for (const nid of noteIds) {
        addEdge(nid, tagId, "tag");
      }
    }
  }

  // Count degrees
  for (const e of edges) {
    const s = rawNodes.get(e.source);
    const t = rawNodes.get(e.target);
    if (s) s.degree += 1;
    if (t) t.degree += 1;
  }

  let nodes = Array.from(rawNodes.values());
  if (!options.includeOrphans) {
    const keptIds = new Set(nodes.filter((n) => n.degree > 0).map((n) => n.id));
    nodes = nodes.filter((n) => keptIds.has(n.id));
  }

  if (nodes.length === 0) {
    return { nodes: [], edges: [] };
  }

  // Deterministic circular initial placement
  const total = nodes.length;
  nodes.sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < total; i++) {
    const angle = (2 * Math.PI * i) / total + ((hashSeed(nodes[i].id) % 30) / 100);
    const r = nodes[i].kind === "tag" ? 135 : 195;
    nodes[i].x = CX + r * Math.cos(angle);
    nodes[i].y = CY + r * Math.sin(angle);
  }

  // Deterministic force-directed relaxation
  const nodeIndex = new Map(nodes.map((n, idx) => [n.id, idx]));
  const ITERATIONS = 75;
  const REPULSION = 3600;
  const SPRING_LEN = 115;
  const SPRING_K = 0.055;
  const GRAVITY = 0.025;

  for (let iter = 0; iter < ITERATIONS; iter++) {
    const fx = new Array(total).fill(0);
    const fy = new Array(total).fill(0);

    // Pairwise repulsion
    for (let i = 0; i < total; i++) {
      for (let j = i + 1; j < total; j++) {
        let dx = nodes[i].x - nodes[j].x;
        let dy = nodes[i].y - nodes[j].y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          dx = 1;
          dy = 1;
          distSq = 2;
        }
        const dist = Math.sqrt(distSq);
        const force = REPULSION / distSq;
        const rx = (dx / dist) * force;
        const ry = (dy / dist) * force;
        fx[i] += rx;
        fy[i] += ry;
        fx[j] -= rx;
        fy[j] -= ry;
      }
    }

    // Spring attraction along edges
    for (const edge of edges) {
      const si = nodeIndex.get(edge.source);
      const ti = nodeIndex.get(edge.target);
      if (si === undefined || ti === undefined) continue;
      const dx = nodes[ti].x - nodes[si].x;
      const dy = nodes[ti].y - nodes[si].y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const targetLen = edge.kind === "wikilink" ? 95 : SPRING_LEN;
      const force = (dist - targetLen) * SPRING_K;
      const ax = (dx / dist) * force;
      const ay = (dy / dist) * force;
      fx[si] += ax;
      fy[si] += ay;
      fx[ti] -= ax;
      fy[ti] -= ay;
    }

    // Gentle center gravity + clamped integration
    const damping = 0.45 * (1 - iter / (ITERATIONS * 1.4));
    for (let i = 0; i < total; i++) {
      fx[i] += (CX - nodes[i].x) * GRAVITY;
      fy[i] += (CY - nodes[i].y) * GRAVITY;

      const stepX = Math.max(-24, Math.min(24, fx[i] * damping));
      const stepY = Math.max(-24, Math.min(24, fy[i] * damping));

      nodes[i].x = Math.max(56, Math.min(WIDTH - 56, nodes[i].x + stepX));
      nodes[i].y = Math.max(52, Math.min(HEIGHT - 52, nodes[i].y + stepY));
    }
  }

  return { nodes, edges };
}
