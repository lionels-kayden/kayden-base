const AUDIO_DB_NAME = "KaydenFocusAudioDB";
const AUDIO_DB_VERSION = 1;
const AUDIO_STORE_NAME = "tracks";

export const MAX_UPLOAD_AUDIO_BYTES = 50 * 1024 * 1024; // 50 MB per track

export const ACCEPTED_AUDIO_EXTENSIONS = [
  ".mp3",
  ".wav",
  ".ogg",
  ".m4a",
  ".aac",
  ".flac",
  ".webm",
] as const;

export interface UploadedAudioMeta {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number | null;
  createdAt: string;
}

export interface UploadedAudioRecord extends UploadedAudioMeta {
  blob: Blob;
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("Trình duyệt không hỗ trợ lưu nhạc ngoại tuyến (IndexedDB)."));
      return;
    }

    const request = window.indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE_NAME)) {
        db.createObjectStore(AUDIO_STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("Không thể mở kho nhạc ngoại tuyến."));
  });
}

export function isSupportedAudioFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith("audio/")) {
    return true;
  }
  const lowerName = file.name.toLowerCase();
  return ACCEPTED_AUDIO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
}

function deriveTrackTitle(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, "").trim();
  return withoutExt.replace(/[_]+/g, " ").trim() || "Nhạc tải lên";
}

function probeAudioDuration(file: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || typeof Audio === "undefined") {
      resolve(null);
      return;
    }

    let settled = false;
    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = "metadata";

    const cleanup = (value: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = "";
      URL.revokeObjectURL(objectUrl);
      resolve(value);
    };

    const timer = window.setTimeout(() => cleanup(null), 4000);

    audio.onloadedmetadata = () => {
      const d = audio.duration;
      cleanup(Number.isFinite(d) && d > 0 ? Math.round(d) : null);
    };
    audio.onerror = () => cleanup(null);
    audio.src = objectUrl;
  });
}

export async function listUploadedAudioTracks(): Promise<UploadedAudioMeta[]> {
  try {
    const db = await openAudioDb();
    return await new Promise<UploadedAudioMeta[]>((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE_NAME, "readonly");
      const store = tx.objectStore(AUDIO_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as UploadedAudioRecord[];
        const metas: UploadedAudioMeta[] = rows
          .map(({ blob: _blob, ...meta }) => {
            void _blob;
            return meta;
          })
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
        resolve(metas);
      };
      req.onerror = () =>
        reject(req.error || new Error("Không thể đọc danh sách nhạc."));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function saveUploadedAudioFile(file: File): Promise<UploadedAudioMeta> {
  if (!isSupportedAudioFile(file)) {
    throw new Error(
      `Định dạng "${file.name}" không được hỗ trợ. Chỉ nhận MP3, WAV, OGG, M4A, AAC, FLAC, WEBM.`
    );
  }
  if (file.size <= 0) {
    throw new Error(`Tệp "${file.name}" rỗng.`);
  }
  if (file.size > MAX_UPLOAD_AUDIO_BYTES) {
    throw new Error(
      `Tệp "${file.name}" vượt quá giới hạn 50 MB (${formatFileSize(file.size)}).`
    );
  }

  const durationSec = await probeAudioDuration(file);
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `audio-${crypto.randomUUID()}`
      : `audio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const record: UploadedAudioRecord = {
    id,
    title: deriveTrackTitle(file.name),
    fileName: file.name,
    mimeType: file.type || "audio/mpeg",
    sizeBytes: file.size,
    durationSec,
    createdAt: new Date().toISOString(),
    blob: file,
  };

  const db = await openAudioDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(AUDIO_STORE_NAME, "readwrite");
    tx.objectStore(AUDIO_STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Không thể lưu tệp nhạc vào bộ nhớ cục bộ."));
    };
  });

  const { blob: _blob, ...meta } = record;
  void _blob;
  return meta;
}

export async function getUploadedAudioBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openAudioDb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE_NAME, "readonly");
      const req = tx.objectStore(AUDIO_STORE_NAME).get(id);
      req.onsuccess = () => {
        const rec = req.result as UploadedAudioRecord | undefined;
        resolve(rec?.blob ?? null);
      };
      req.onerror = () => reject(req.error || new Error("Không thể đọc tệp nhạc."));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function deleteUploadedAudioTrack(id: string): Promise<void> {
  const db = await openAudioDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(AUDIO_STORE_NAME, "readwrite");
    tx.objectStore(AUDIO_STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Không thể xóa tệp nhạc."));
    };
  });
}

export function formatAudioDuration(sec: number | null | undefined): string {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec < 0) {
    return "--:--";
  }
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${rem.toString().padStart(2, "0")}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
