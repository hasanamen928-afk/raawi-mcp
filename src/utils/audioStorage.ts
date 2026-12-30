import type { GeneratedClip, SavedNarratorTake, VoiceId } from "../types/narration";

const DB_NAME = "rawi_studio_audio_db";
const DB_VERSION = 1;
const STORE_NAME = "studio_state";

interface PersistedAudioState {
  clipsStore: Record<string, GeneratedClip>;
  voicePreviews: Partial<Record<VoiceId, string>>;
  savedTakes: SavedNarratorTake[];
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB"));
  });
}

export async function loadPersistedAudioState(): Promise<PersistedAudioState | null> {
  try {
    const db = await openAudioDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get("latest");
      req.onsuccess = () => {
        db.close();
        resolve((req.result as PersistedAudioState | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

export async function savePersistedAudioState(state: PersistedAudioState): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(state, "latest");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore storage quota or private-mode IndexedDB errors
  }
}
