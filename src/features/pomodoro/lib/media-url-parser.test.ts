import { describe, it, expect } from "vitest";
import {
  parseYouTubeUrl,
  parseSoundCloudUrl,
  detectAndParseMediaUrl,
} from "./media-url-parser";

describe("media-url-parser", () => {
  it("parses standard YouTube watch, short, shorts, live, music, and raw ID URLs", () => {
    expect(parseYouTubeUrl("https://www.youtube.com/watch?v=Dx5qFachd3A")?.videoId).toBe(
      "Dx5qFachd3A"
    );
    expect(parseYouTubeUrl("https://youtu.be/4xDzrJKXOOY")?.videoId).toBe("4xDzrJKXOOY");
    expect(parseYouTubeUrl("https://www.youtube.com/live/Dx5qFachd3A")?.videoId).toBe(
      "Dx5qFachd3A"
    );
    expect(parseYouTubeUrl("https://www.youtube.com/shorts/Dx5qFachd3A")?.videoId).toBe(
      "Dx5qFachd3A"
    );
    expect(parseYouTubeUrl("https://music.youtube.com/watch?v=Dx5qFachd3A")?.videoId).toBe(
      "Dx5qFachd3A"
    );
    expect(parseYouTubeUrl("Dx5qFachd3A")?.videoId).toBe("Dx5qFachd3A");
  });

  it("parses YouTube playlists with or without video ID", () => {
    const withVideo = parseYouTubeUrl(
      "https://www.youtube.com/watch?v=Dx5qFachd3A&list=PL1234567890"
    );
    expect(withVideo?.videoId).toBe("Dx5qFachd3A");
    expect(withVideo?.listId).toBe("PL1234567890");
    expect(withVideo?.embedUrl).toContain("list=PL1234567890");

    const playlistOnly = parseYouTubeUrl(
      "https://www.youtube.com/playlist?list=PLabcdef12345"
    );
    expect(playlistOnly?.videoId).toBeNull();
    expect(playlistOnly?.listId).toBe("PLabcdef12345");
    expect(playlistOnly?.embedUrl).toContain("videoseries?list=PLabcdef12345");
  });

  it("parses SoundCloud track, set, mobile, shortlink, and widget URLs", () => {
    const track = parseSoundCloudUrl("https://soundcloud.com/lofi-hip-hop/chill-rain");
    expect(track?.canonicalUrl).toBe("https://soundcloud.com/lofi-hip-hop/chill-rain");
    expect(track?.embedUrl).toContain("https://w.soundcloud.com/player/?url=");

    const mobile = parseSoundCloudUrl("https://m.soundcloud.com/artist/sets/focus-mix");
    expect(mobile?.canonicalUrl).toBe("https://soundcloud.com/artist/sets/focus-mix");

    const short = parseSoundCloudUrl("https://on.soundcloud.com/AbCd123");
    expect(short?.canonicalUrl).toBe("https://on.soundcloud.com/AbCd123");

    const widget = parseSoundCloudUrl(
      "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Ftrack"
    );
    expect(widget?.canonicalUrl).toBe("https://soundcloud.com/artist/track");
  });

  it("rejects invalid or unsafe URLs", () => {
    expect(parseYouTubeUrl("")).toBeNull();
    expect(parseYouTubeUrl("javascript:alert(1)")).toBeNull();
    expect(parseSoundCloudUrl("javascript:alert(1)")).toBeNull();
    expect(parseSoundCloudUrl("https://evil.com/soundcloud.com/track")).toBeNull();
    expect(parseSoundCloudUrl("https://soundcloud.com/")).toBeNull();
    expect(parseSoundCloudUrl("https://soundcloud.com/discover")).toBeNull();
  });

  it("detects media source automatically", () => {
    expect(detectAndParseMediaUrl("https://youtu.be/Dx5qFachd3A")?.source).toBe("youtube");
    expect(
      detectAndParseMediaUrl("https://soundcloud.com/kayden/deep-focus")?.source
    ).toBe("soundcloud");
    expect(detectAndParseMediaUrl("https://example.com/music.mp3")).toBeNull();
  });
});
