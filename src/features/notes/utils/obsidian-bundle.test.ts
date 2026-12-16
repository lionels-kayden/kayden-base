import { describe, expect, it } from "vitest";
import {
  buildObsidianZipBytes,
  buildPrintableNoteHtml,
  buildStoredZip,
  serializeNoteToObsidianMarkdown,
} from "./obsidian-bundle";
import { parseImportedMarkdown } from "./second-brain-utils";
import type { NoteWithDetails, NotebookWithNotesCount } from "@/types/database.types";

describe("obsidian-bundle & YAML import", () => {
  const sampleNote: NoteWithDetails = {
    id: "n-1",
    user_id: "u-1",
    notebook_id: "nb-1",
    project_id: null,
    linked_card_id: null,
    linked_contact_id: null,
    title: "Kiến trúc RAG",
    content: "Nội dung với [[Second Brain]]",
    excerpt: "Nội dung với",
    note_type: "note",
    journal_date: null,
    source_url: "https://example.com",
    tags: ["ai", "rag"],
    is_pinned: true,
    is_archived: false,
    word_count: 5,
    embedding: null,
    attached_drive_file_ids: [],
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-10T00:00:00.000Z",
    attachments: [],
  };

  it("serializes note with Obsidian YAML frontmatter and preserves wiki-links", () => {
    const md = serializeNoteToObsidianMarkdown(sampleNote, "Nghiên cứu");
    expect(md.startsWith("---\n")).toBe(true);
    expect(md).toContain('title: "Kiến trúc RAG"');
    expect(md).toContain('notebook: "Nghiên cứu"');
    expect(md).toContain("[[Second Brain]]");

    const reimported = parseImportedMarkdown("test.md", md);
    expect(reimported.title).toBe("Kiến trúc RAG");
    expect(reimported.tags).toEqual(["ai", "rag"]);
    expect(reimported.content).toContain("[[Second Brain]]");
  });

  it("builds valid PKZIP Store archive with local & central directory headers", () => {
    const zip = buildStoredZip([{ name: "Inbox/test.md", content: "# Hello" }]);
    // Local File Header signature PK\x03\x04
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);
    // EOCD signature PK\x05\x06 at end - 22
    const eocdOffset = zip.length - 22;
    expect(zip[eocdOffset]).toBe(0x50);
    expect(zip[eocdOffset + 1]).toBe(0x4b);
    expect(zip[eocdOffset + 2]).toBe(0x05);
    expect(zip[eocdOffset + 3]).toBe(0x06);

    const notebooks: NotebookWithNotesCount[] = [
      {
        id: "nb-1",
        user_id: "u-1",
        name: "Nghiên cứu",
        icon: "📚",
        color: "#6366f1",
        is_default: false,
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
        notes_count: 1,
      },
    ];
    const bundle = buildObsidianZipBytes([sampleNote, sampleNote], notebooks);
    expect(bundle.length).toBeGreaterThan(zip.length);
  });

  it("escapes HTML metadata safely in printable PDF HTML", () => {
    const html = buildPrintableNoteHtml({
      title: "<script>alert(1)</script>",
      rawMarkdownFallback: "Body <img onerror=alert(1)>",
      tags: ["<xss>"],
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;xss&gt;");
  });
});
