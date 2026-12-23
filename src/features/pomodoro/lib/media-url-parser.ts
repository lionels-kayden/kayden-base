export type ExternalMediaSource = "youtube" | "soundcloud";

export interface ParsedYouTubeUrl {
  videoId: string | null;
  listId: string | null;
  embedUrl: string;
}

export interface ParsedSoundCloudUrl {
  canonicalUrl: string;
  embedUrl: string;
}

export interface ParsedExternalMedia {
  source: ExternalMediaSource;
  canonicalUrl: string;
  embedUrl: string;
  videoId?: string | null;
  listId?: string | null;
}

/**
 * Extracts videoId and/or playlist listId from any standard YouTube link format:
 * - https://www.youtube.com/watch?v=VIDEO_ID
 * - https://youtu.be/VIDEO_ID
 * - https://www.youtube.com/embed/VIDEO_ID
 * - https://www.youtube.com/live/VIDEO_ID
 * - https://www.youtube.com/shorts/VIDEO_ID
 * - https://music.youtube.com/watch?v=VIDEO_ID
 * - Playlist URLs containing list=PLAYLIST_ID
 * - Raw 11-character video ID
 */
export function parseYouTubeUrl(rawInput: string): ParsedYouTubeUrl | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let videoId: string | null = null;
  let listId: string | null = null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    videoId = trimmed;
  } else {
    try {
      const normalized =
        trimmed.startsWith("http://") || trimmed.startsWith("https://")
          ? trimmed
          : `https://${trimmed}`;
      const parsedUrl = new URL(normalized);
      if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
        return null;
      }
      const host = parsedUrl.hostname.replace(/^www\./, "").toLowerCase();

      listId = parsedUrl.searchParams.get("list");

      if (host === "youtu.be") {
        const seg = parsedUrl.pathname.split("/").filter(Boolean)[0];
        if (seg && /^[a-zA-Z0-9_-]{11}$/.test(seg)) {
          videoId = seg;
        }
      } else if (
        host === "youtube.com" ||
        host === "m.youtube.com" ||
        host === "music.youtube.com" ||
        host === "youtube-nocookie.com"
      ) {
        const vParam = parsedUrl.searchParams.get("v");
        if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
          videoId = vParam;
        } else {
          const segments = parsedUrl.pathname.split("/").filter(Boolean);
          if (
            segments.length >= 2 &&
            ["embed", "live", "shorts", "v"].includes(segments[0])
          ) {
            const candidate = segments[1];
            if (candidate && /^[a-zA-Z0-9_-]{11}$/.test(candidate)) {
              videoId = candidate;
            }
          }
        }
      }
    } catch {
      if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
        return null;
      }
      const vMatch = trimmed.match(
        /(?:v=|youtu\.be\/|embed\/|live\/|shorts\/)([a-zA-Z0-9_-]{11})/
      );
      if (vMatch?.[1]) videoId = vMatch[1];

      const listMatch = trimmed.match(/[?&]list=([a-zA-Z0-9_-]+)/);
      if (listMatch?.[1]) listId = listMatch[1];
    }
  }

  if (!videoId && !listId) {
    return null;
  }

  const safeListId =
    listId && /^[a-zA-Z0-9_-]{8,128}$/.test(listId) ? listId : null;
  if (!videoId && !safeListId) {
    return null;
  }

  const originValue =
    typeof window !== "undefined" &&
    window.location?.origin &&
    (window.location.origin.startsWith("http://") ||
      window.location.origin.startsWith("https://"))
      ? window.location.origin
      : "";

  const originParam = originValue
    ? `&origin=${encodeURIComponent(originValue)}&widget_referrer=${encodeURIComponent(originValue)}`
    : "";

  let embedUrl = "";
  if (videoId && safeListId) {
    embedUrl = `https://www.youtube.com/embed/${videoId}?list=${encodeURIComponent(
      safeListId
    )}&enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1${originParam}`;
  } else if (safeListId) {
    embedUrl = `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(
      safeListId
    )}&enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1${originParam}`;
  } else {
    embedUrl = `https://www.youtube.com/embed/${videoId}?enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1${originParam}`;
  }

  return { videoId, listId: safeListId, embedUrl };
}

const SOUNDCLOUD_ALLOWED_HOSTS = new Set([
  "soundcloud.com",
  "m.soundcloud.com",
  "on.soundcloud.com",
]);

function buildSoundCloudEmbedUrl(canonicalUrl: string): string {
  return `https://w.soundcloud.com/player/?url=${encodeURIComponent(
    canonicalUrl
  )}&color=%23f97316&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false`;
}

/**
 * Validates SoundCloud track, playlist/set, shortlink, or widget embed URLs:
 * - https://soundcloud.com/artist/track
 * - https://soundcloud.com/artist/sets/playlist
 * - https://m.soundcloud.com/artist/track
 * - https://on.soundcloud.com/SHORTCODE
 * - https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2F...
 */
export function parseSoundCloudUrl(rawInput: string): ParsedSoundCloudUrl | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return null;
  }

  let parsedUrl: URL;
  try {
    const normalized =
      trimmed.startsWith("http://") || trimmed.startsWith("https://")
        ? trimmed
        : `https://${trimmed}`;
    parsedUrl = new URL(normalized);
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    return null;
  }

  const host = parsedUrl.hostname.replace(/^www\./, "").toLowerCase();

  // Unwrap official SoundCloud widget player URLs
  if (host === "w.soundcloud.com" && parsedUrl.pathname.startsWith("/player")) {
    const innerUrl = parsedUrl.searchParams.get("url");
    if (!innerUrl) return null;
    return parseSoundCloudUrl(innerUrl);
  }

  if (!SOUNDCLOUD_ALLOWED_HOSTS.has(host)) {
    return null;
  }

  const segments = parsedUrl.pathname.split("/").filter(Boolean);
  if (segments.length === 0) {
    return null;
  }

  // on.soundcloud.com/<short-code> or soundcloud.com/<artist>/<track|sets/...>
  if (host === "on.soundcloud.com") {
    const code = segments[0];
    if (!code || !/^[a-zA-Z0-9_-]{3,64}$/.test(code)) return null;
    const canonicalUrl = `https://on.soundcloud.com/${code}`;
    return { canonicalUrl, embedUrl: buildSoundCloudEmbedUrl(canonicalUrl) };
  }

  // Avoid generic root pages like /discover, /feed, /stream, /you
  const reservedRoots = new Set(["discover", "feed", "stream", "you", "upload", "search", "settings"]);
  if (reservedRoots.has(segments[0].toLowerCase()) && segments.length === 1) {
    return null;
  }

  const normalizedHost = "soundcloud.com";
  const cleanPath = `/${segments.map((s) => encodeURIComponent(decodeURIComponent(s))).join("/")}`;
  const canonicalUrl = `https://${normalizedHost}${cleanPath}`;

  return {
    canonicalUrl,
    embedUrl: buildSoundCloudEmbedUrl(canonicalUrl),
  };
}

/**
 * Automatically detects whether a pasted URL is YouTube or SoundCloud.
 */
export function detectAndParseMediaUrl(rawInput: string): ParsedExternalMedia | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const sc = parseSoundCloudUrl(trimmed);
  if (sc) {
    return {
      source: "soundcloud",
      canonicalUrl: sc.canonicalUrl,
      embedUrl: sc.embedUrl,
    };
  }

  const yt = parseYouTubeUrl(trimmed);
  if (yt) {
    const canonicalUrl = yt.videoId
      ? `https://www.youtube.com/watch?v=${yt.videoId}${yt.listId ? `&list=${yt.listId}` : ""}`
      : `https://www.youtube.com/playlist?list=${yt.listId}`;
    return {
      source: "youtube",
      canonicalUrl,
      embedUrl: yt.embedUrl,
      videoId: yt.videoId,
      listId: yt.listId,
    };
  }

  return null;
}
