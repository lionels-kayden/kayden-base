import { describe, expect, it } from "vitest";
import {
  extractMarkdownOutline,
  extractOutgoingWikiLinks,
  normalizeVietnameseText,
  parseImportedMarkdown,
} from "./second-brain-utils";

describe("second-brain-utils", () => {
  it("normalizes Vietnamese accents including đ -> d", () => {
    expect(normalizeVietnameseText("Đại học Bách Khoa Hà Nội")).toBe(
      "dai hoc bach khoa ha noi"
    );
  });

  it("extracts headings with deduplicated ids and ignores fenced code blocks", () => {
    const md = [
      "# Tổng quan",
      "```bash",
      "# Không phải heading",
      "```",
      "## Ghi chú",
      "## Ghi chú",
    ].join("\n");

    const outline = extractMarkdownOutline(md);
    expect(outline).toHaveLength(3);
    expect(outline.map((h) => h.id)).toEqual([
      "sb-h1-tong-quan",
      "sb-h2-ghi-chu",
      "sb-h2-ghi-chu-2",
    ]);
  });

  it("extracts wiki-links outside inline/fenced code blocks", () => {
    const md = "Xem [[Roadmap 2026]], `[[Ignored]]` và [[Roadmap 2026]]";
    expect(extractOutgoingWikiLinks(md)).toEqual(["Roadmap 2026"]);
  });

  it("parses imported markdown filename, H1 title, and hashtags", () => {
    const parsed = parseImportedMarkdown(
      "fallback.md",
      "# Kế hoạch Q1\nNội dung #strategy #okrs"
    );
    expect(parsed.title).toBe("Kế hoạch Q1");
    expect(parsed.tags).toEqual(["strategy", "okrs"]);
  });
});
