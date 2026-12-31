import type { TabDocument } from '../types/tab';
import { createInitialSampleTabs } from '../data/sampleTabs';

const DB_NAME = 'tabstudio-db';
const DB_VERSION = 1;
const STORE_NAME = 'tabs';
const LOCAL_STORAGE_KEY = 'tabstudio_tabs_fallback_v1';

export interface BrowserCapabilities {
  indexedDB: boolean;
  webAudio: boolean;
  serviceWorker: boolean;
}

export function detectBrowserCapabilities(): BrowserCapabilities {
  const hasWindow = typeof window !== 'undefined';
  return {
    indexedDB: hasWindow && typeof window.indexedDB !== 'undefined',
    webAudio:
      hasWindow &&
      (typeof window.AudioContext !== 'undefined' ||
        typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext !==
          'undefined'),
    serviceWorker:
      typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Error abriendo IndexedDB'));
  });
}

function readLocalStorageFallback(): TabDocument[] | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TabDocument[]) : null;
  } catch {
    return null;
  }
}

function writeLocalStorageFallback(tabs: TabDocument[]): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(tabs));
  } catch {
    // Si incluso localStorage falla (modo privado o cuota), mantenemos estado en memoria
  }
}

export async function loadAllTabs(): Promise<{ tabs: TabDocument[]; backend: 'indexeddb' | 'localstorage' | 'memory' }> {
  try {
    const db = await openDatabase();
    const tabs = await new Promise<TabDocument[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as TabDocument[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    if (tabs.length === 0) {
      const initial = createInitialSampleTabs();
      await saveAllTabs(initial);
      return { tabs: initial, backend: 'indexeddb' };
    }
    return { tabs, backend: 'indexeddb' };
  } catch {
    const fallback = readLocalStorageFallback();
    if (fallback && fallback.length > 0) {
      return { tabs: fallback, backend: 'localstorage' };
    }
    const initial = createInitialSampleTabs();
    writeLocalStorageFallback(initial);
    return { tabs: initial, backend: typeof window !== 'undefined' && window.localStorage ? 'localstorage' : 'memory' };
  }
}

export async function saveAllTabs(tabs: TabDocument[]): Promise<void> {
  writeLocalStorageFallback(tabs);
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const tab of tabs) {
        store.put(tab);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ya persistido en localStorage si estaba disponible
  }
}

export async function saveTab(tab: TabDocument): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(tab);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const existing = readLocalStorageFallback() ?? [];
    const idx = existing.findIndex((t) => t.id === tab.id);
    if (idx >= 0) {
      existing[idx] = tab;
    } else {
      existing.push(tab);
    }
    writeLocalStorageFallback(existing);
  }
}

export async function deleteTabById(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const existing = readLocalStorageFallback() ?? [];
    writeLocalStorageFallback(existing.filter((t) => t.id !== id));
  }
}
