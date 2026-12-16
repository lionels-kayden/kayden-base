import assert from "node:assert/strict";
import {
  normalizeVietnameseText,
  findSearchSnippet,
  extractMarkdownOutline,
  extractOutgoingWikiLinks,
  computeRelatedNotes,
  buildNoteFromTemplate,
  exportNoteAsMarkdown,
  parseImportedMarkdown,
  buildKnowledgeGraphData,
} from "../src/features/notes/utils/second-brain-utils.ts";
import {
  generateDemoNotes,
  generateDemoNotebooks,
} from "../src/features/notes/demo-seed.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("Running Second Brain Studio v2 unit tests...");

const demoNotes = generateDemoNotes();
const demoNotebooks = generateDemoNotebooks();

test("normalizeVietnameseText strips Vietnamese accents and đ/Đ accurately", () => {
  assert.equal(normalizeVietnameseText("Bảo Mật & Đăng Nhập"), "bao mat & dang nhap");
  assert.equal(normalizeVietnameseText("Tối ưu hóa pgvector"), "toi uu hoa pgvector");
});

test("findSearchSnippet matches accent-insensitive queries & builds snippet", () => {
  const res = findSearchSnippet(demoNotes[0], "bao mat");
  assert.equal(res.matched, true);
  assert.ok(res.score >= 5);
  assert.ok(res.snippet.length > 10);

  const miss = findSearchSnippet(demoNotes[0], "khong-ton-tai-xyz-999");
  assert.equal(miss.matched, false);
});

test("extractMarkdownOutline ignores headings inside fenced code blocks", () => {
  const md = [
    "# Main Heading",
    "Some text",
    "```bash",
    "# Not a markdown heading",
    "## Also inside code block",
    "```",
    "## Sub Section",
    "### Detail Item",
  ].join("\n");

  const outline = extractMarkdownOutline(md);
  assert.equal(outline.length, 3);
  assert.deepEqual(
    outline.map((o) => ({ level: o.level, text: o.text, lineIndex: o.lineIndex })),
    [
      { level: 1, text: "Main Heading", lineIndex: 0 },
      { level: 2, text: "Sub Section", lineIndex: 6 },
      { level: 3, text: "Detail Item", lineIndex: 7 },
    ]
  );
});

test("extractOutgoingWikiLinks ignores inline and fenced code blocks", () => {
  const md = [
    "Link to [[Note Alpha]] and [[Note Alpha]] again.",
    "Inline code `[[Ignored Inline]]` should stay ignored.",
    "```md",
    "[[Ignored Fenced]]",
    "```",
    "Second link [[Note Beta]].",
  ].join("\n");

  const links = extractOutgoingWikiLinks(md);
  assert.deepEqual(links, ["Note Alpha", "Note Beta"]);
});

test("computeRelatedNotes ranks connected notes locally without LLM", () => {
  const related = computeRelatedNotes(demoNotes[0], demoNotes, 3);
  assert.ok(related.length >= 1);
  assert.ok(related[0].score > 0);
  assert.ok(related[0].reasons.length > 0);
});

test("buildKnowledgeGraphData is 100% deterministic with zero NaN coordinates", () => {
  const g1 = buildKnowledgeGraphData(demoNotes, demoNotebooks, {
    includeTags: true,
    includeOrphans: true,
  });
  const g2 = buildKnowledgeGraphData(demoNotes, demoNotebooks, {
    includeTags: true,
    includeOrphans: true,
  });

  assert.ok(g1.nodes.length >= demoNotes.length);
  assert.ok(g1.edges.some((e) => e.kind === "wikilink"));
  assert.deepEqual(g1, g2);
  for (const n of g1.nodes) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y));
  }
});

test("buildNoteFromTemplate builds valid payloads for templates", () => {
  const daily = buildNoteFromTemplate("daily_journal", new Date(2026, 10, 28));
  assert.equal(daily.note_type, "daily_journal");
  assert.equal(daily.journal_date, "2026-11-28");
  assert.ok(daily.content.includes("28/11/2026"));

  const meeting = buildNoteFromTemplate("meeting_note", new Date(2026, 10, 28));
  assert.equal(meeting.note_type, "meeting_note");
  assert.ok(meeting.tags.includes("meeting"));
});

test("exportNoteAsMarkdown and parseImportedMarkdown round-trip title and tags", () => {
  const exported = exportNoteAsMarkdown(demoNotes[0]);
  assert.ok(exported.includes("# Kiến trúc Két sắt Bảo mật"));
  assert.ok(exported.includes("#kien-truc"));

  const imported = parseImportedMarkdown("my-file.md", "# Test Imported Note\n\nContent with #architecture and #notes");
  assert.equal(imported.title, "Test Imported Note");
  assert.ok(imported.tags.includes("architecture"));
  assert.ok(imported.tags.includes("notes"));
});

console.log(`All ${passed} tests passed!`);
