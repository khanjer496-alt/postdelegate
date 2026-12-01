export type SlideshowMakerDraft = {
  id: string;
  name: string;
  blueprint: 'tips' | 'story' | 'checklist';
  slides: Array<{
    id: string;
    text: string;
    photo?: { blob: Blob; name: string };
  }>;
};

const STORE = 'drafts';
const KEY = 'current';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('postdelegate-slideshow-maker', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withDraftStore<T>(
  mode: IDBTransactionMode,
  useStore: (store: IDBObjectStore) => () => T
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = database.transaction(STORE, mode);
      const result = useStore(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(result());
      tx.onabort = () =>
        reject(tx.error ?? new Error('Draft transaction aborted'));
    });
  } finally {
    database.close();
  }
}

export function readSlideshowDraft(): Promise<SlideshowMakerDraft | undefined> {
  return withDraftStore('readonly', (store) => {
    const request = store.get(KEY);
    return () => request.result as SlideshowMakerDraft | undefined;
  });
}

export function saveSlideshowDraft(draft: SlideshowMakerDraft): Promise<void> {
  return withDraftStore('readwrite', (store) => {
    store.put(draft, KEY);
    return () => undefined;
  });
}

export function clearSlideshowDraft(draftId: string): Promise<void> {
  return withDraftStore('readwrite', (store) => {
    const request = store.get(KEY);
    request.onsuccess = () => {
      if (request.result?.id === draftId) {
        store.delete(KEY);
      }
    };
    return () => undefined;
  });
}
