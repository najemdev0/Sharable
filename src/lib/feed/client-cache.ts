export interface CachedHomeFeed {
  posts: Array<Record<string, unknown>>;
  cursor: string | null;
  hasMore: boolean;
}

const DATABASE_NAME = 'sharable-feed-cache';
const DATABASE_VERSION = 1;
const STORE_NAME = 'home-feeds';

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.reject(new Error('IndexedDB is unavailable'));
  }

  if (!databasePromise) {
    databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          databasePromise = null;
        };
        resolve(database);
      };
      request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'));
      request.onblocked = () => reject(new Error('IndexedDB upgrade is blocked'));
    }).catch((error) => {
      databasePromise = null;
      throw error;
    });
  }

  return databasePromise;
}

function cacheKey(userId: string, mode: 'explore' | 'following'): string {
  return `${userId}:${mode}`;
}

export async function getCachedHomeFeed(
  userId: string,
  mode: 'explore' | 'following',
): Promise<CachedHomeFeed | null> {
  try {
    const database = await openDatabase();
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(cacheKey(userId, mode));
      request.onsuccess = () => resolve((request.result as CachedHomeFeed | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error('Could not read feed cache'));
    });
  } catch {
    return null;
  }
}

export async function setCachedHomeFeed(
  userId: string,
  mode: 'explore' | 'following',
  feed: CachedHomeFeed,
): Promise<void> {
  try {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(feed, cacheKey(userId, mode));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save feed cache'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Feed cache write was aborted'));
    });
  } catch {
  }
}
