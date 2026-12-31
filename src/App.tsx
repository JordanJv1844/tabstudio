import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Menu,
  Cloud,
  Pencil,
  Eye,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import type {
  AppView,
  GuitarStringNumber,
  TabDocument,
  TabNote,
  ThemeMode,
} from './types/tab';
import { createInitialSampleTabs } from './data/sampleTabs';
import { positionToNote, STANDARD_TUNING } from './engine/guitarTheory';
import { audioEngine, type GuitarTimbre } from './engine/audioEngine';
import { serializeTabsToJson } from './engine/jsonSchema';
import {
  deleteTabById,
  detectBrowserCapabilities,
  loadAllTabs,
  saveAllTabs,
  saveTab,
} from './storage/tabStorage';
import {
  downloadLibraryFromGist,
  loadSyncConfig,
  mergeTabsByLatestUpdatedAt,
  saveSyncConfig,
  uploadLibraryToGist,
  type GitHubSyncConfig,
} from './storage/githubGistSync';
import {
  TabEditor,
  type LoopSlotRange,
  type SelectedNoteRef,
} from './components/TabEditor';
import {
  InteractiveFretboard,
  type SelectedNoteItem,
} from './components/InteractiveFretboard';
import { TabScanner } from './components/TabScanner';
import { LibraryPanel } from './components/LibraryPanel';
import {
  GitHubSyncModal,
  type SyncStatusState,
} from './components/GitHubSyncModal';
import { SideDrawer } from './components/SideDrawer';
import { BottomPlayerBar } from './components/BottomPlayerBar';
import { FloatingToast, type ToastMessage } from './components/FloatingToast';

const MAX_HISTORY = 40;
const AUTO_SYNC_DEBOUNCE_MS = 3500;

function recomputeTabNotes(tab: TabDocument): TabDocument {
  return {
    ...tab,
    measures: tab.measures.map((m, idx) => ({
      ...m,
      index: idx,
      notes: m.notes.map((n) => {
        if (n.fret === null) {
          return { ...n, noteName: '?', octave: null, uncertain: true };
        }
        const info = positionToNote(n.string, n.fret, tab.metadata.tuning);
        return {
          ...n,
          noteName: info.noteName,
          octave: info.octave,
          uncertain: false,
        };
      }),
    })),
  };
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = window.localStorage.getItem('tabstudio_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [view, setView] = useState<AppView>('editor');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [showFretboard, setShowFretboard] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true,
  );

  const [tabs, setTabs] = useState<TabDocument[]>(() => createInitialSampleTabs());
  const [activeTabId, setActiveTabId] = useState<string>(() => createInitialSampleTabs()[0].id);
  const [storageBackend, setStorageBackend] = useState<'indexeddb' | 'localstorage' | 'memory'>('indexeddb');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [pastedImageFile, setPastedImageFile] = useState<File | null>(null);

  // Sincronización privada con GitHub Gists (auto-sync con debounce)
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncConfig, setSyncConfig] = useState<GitHubSyncConfig>(() => loadSyncConfig());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>(() => {
    const cfg = loadSyncConfig();
    if (cfg.token && cfg.gistId && cfg.lastSyncedAt) {
      return { kind: 'synced', lastSyncedAt: cfg.lastSyncedAt, errorMessage: null };
    }
    return { kind: 'unconfigured', lastSyncedAt: null, errorMessage: null };
  });

  // Selección (1 o varias notas) y cursor de reproducción
  const [selectedNoteRefs, setSelectedNoteRefs] = useState<SelectedNoteRef[]>([]);
  const [cursorSlot, setCursorSlot] = useState(0);
  const [undoStack, setUndoStack] = useState<TabDocument[]>([]);
  const [redoStack, setRedoStack] = useState<TabDocument[]>([]);

  // Reproductor y Loop A-B
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedPercent, setSpeedPercent] = useState(100);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopRange, setLoopRange] = useState<LoopSlotRange>({ startSlot: 0, endSlot: 11 });
  const [playingSlot, setPlayingSlot] = useState<number | null>(null);
  const [volume, setVolume] = useState(() => audioEngine.getVolume());
  const [timbre, setTimbre] = useState<GuitarTimbre>(() => audioEngine.getTimbre());

  const capabilities = useMemo(() => detectBrowserCapabilities(), []);
  const lastDigitPressRef = useRef<{ digit: number; time: number } | null>(null);

  // Refs para auto-sync agrupado sin cierres obsoletos
  const latestTabsRef = useRef<TabDocument[]>(tabs);
  const syncConfigRef = useRef<GitHubSyncConfig>(syncConfig);
  const syncTimerRef = useRef<number | null>(null);
  const hasPendingSyncRef = useRef(false);

  useEffect(() => {
    latestTabsRef.current = tabs;
  }, [tabs]);

  useEffect(() => {
    syncConfigRef.current = syncConfig;
  }, [syncConfig]);

  const showToast = useCallback((text: string, type: ToastMessage['type'] = 'ok') => {
    setToast({ id: Date.now() + Math.random(), type, text });
  }, []);

  // Dispara subida agrupada a GitHub Gist cuando hay token + gistId configurados
  const flushAutoSync = useCallback(async () => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (!hasPendingSyncRef.current) return;

    const cfg = syncConfigRef.current;
    if (!cfg.token.trim() || !cfg.gistId.trim()) {
      hasPendingSyncRef.current = false;
      return;
    }

    hasPendingSyncRef.current = false;
    setIsSyncing(true);
    try {
      const res = await uploadLibraryToGist(cfg.token, cfg.gistId, latestTabsRef.current);
      const nextCfg: GitHubSyncConfig = { ...cfg, lastSyncedAt: res.updatedAt };
      saveSyncConfig(nextCfg);
      setSyncConfig(nextCfg);
      setSyncStatus({ kind: 'synced', lastSyncedAt: res.updatedAt, errorMessage: null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error de sincronización';
      setSyncStatus({ kind: 'error', lastSyncedAt: cfg.lastSyncedAt, errorMessage: msg });
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const scheduleAutoSync = useCallback(() => {
    const cfg = syncConfigRef.current;
    if (!cfg.token.trim() || !cfg.gistId.trim()) return;
    hasPendingSyncRef.current = true;
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      void flushAutoSync();
    }, AUTO_SYNC_DEBOUNCE_MS);
  }, [flushAutoSync]);

  // Subir cambios pendientes si el usuario minimiza/cambia de pestaña
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && hasPendingSyncRef.current) {
        void flushAutoSync();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [flushAutoSync]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('tabstudio_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Carga inicial desde IndexedDB + sincronización automática silenciosa desde GitHub si está configurado
  useEffect(() => {
    let active = true;
    void loadAllTabs().then(async ({ tabs: loaded, backend }) => {
      if (!active) return;
      setStorageBackend(backend);
      let currentTabs = loaded;
      if (loaded.length > 0) {
        setTabs(loaded);
        setActiveTabId(loaded[0].id);
        const spm = Math.max(4, loaded[0].metadata.timeSignature.beats * 2);
        setLoopRange({
          startSlot: 0,
          endSlot: Math.max(0, loaded[0].measures.length * spm - 1),
        });
      }

      const cfg = loadSyncConfig();
      if (cfg.token.trim() && cfg.gistId.trim()) {
        setIsSyncing(true);
        try {
          const remote = await downloadLibraryFromGist(cfg.token, cfg.gistId);
          if (!active) return;
          const merged = mergeTabsByLatestUpdatedAt(currentTabs, remote.tabs);
          setTabs(merged);
          void saveAllTabs(merged);
          const nextCfg: GitHubSyncConfig = { ...cfg, lastSyncedAt: remote.updatedAt };
          saveSyncConfig(nextCfg);
          setSyncConfig(nextCfg);
          setSyncStatus({ kind: 'synced', lastSyncedAt: remote.updatedAt, errorMessage: null });
        } catch (err) {
          if (!active) return;
          const msg = err instanceof Error ? err.message : 'No se pudo sincronizar al iniciar.';
          setSyncStatus({ kind: 'error', lastSyncedAt: cfg.lastSyncedAt, errorMessage: msg });
        } finally {
          if (active) setIsSyncing(false);
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  const slotsPerMeasure = activeTab
    ? Math.max(4, activeTab.metadata.timeSignature.beats * 2)
    : 6;
  const totalSlots = activeTab ? activeTab.measures.length * slotsPerMeasure : 0;

  useEffect(() => {
    if (totalSlots <= 0) return;
    const maxSlot = totalSlots - 1;
    setCursorSlot((c) => Math.min(c, maxSlot));
    setLoopRange((prev) => ({
      startSlot: Math.min(prev.startSlot, maxSlot),
      endSlot: Math.min(Math.max(prev.endSlot, prev.startSlot), maxSlot),
    }));
  }, [activeTab?.id, totalSlots]);

  const selectedNoteItems: SelectedNoteItem[] = useMemo(() => {
    if (!activeTab) return [];
    const items: SelectedNoteItem[] = [];
    for (const ref of selectedNoteRefs) {
      const m = activeTab.measures[ref.measureIndex];
      const n = m?.notes.find((note) => note.id === ref.noteId);
      if (n) items.push({ measureIndex: ref.measureIndex, note: n });
    }
    return items;
  }, [activeTab, selectedNoteRefs]);

  const primarySelectedRef = selectedNoteRefs.length === 1 ? selectedNoteRefs[0] : null;

  const commitActiveTab = useCallback(
    (updater: (current: TabDocument) => TabDocument, pushHistory = true) => {
      setTabs((prevTabs) => {
        const current = prevTabs.find((t) => t.id === activeTabId) ?? prevTabs[0];
        if (!current) return prevTabs;
        if (pushHistory) {
          setUndoStack((hist) => [...hist.slice(-(MAX_HISTORY - 1)), current]);
          setRedoStack([]);
        }
        const updated = updater(current);
        const nextDoc = recomputeTabNotes({
          ...updated,
          metadata: {
            ...updated.metadata,
            updatedAt: new Date().toISOString(),
          },
        });
        void saveTab(nextDoc);
        return prevTabs.map((t) => (t.id === current.id ? nextDoc : t));
      });
      scheduleAutoSync();
    },
    [activeTabId, scheduleAutoSync],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0 || !activeTab) return prev;
      const previous = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-(MAX_HISTORY - 1)), activeTab]);
      setTabs((all) => all.map((t) => (t.id === previous.id ? previous : t)));
      void saveTab(previous);
      scheduleAutoSync();
      return prev.slice(0, -1);
    });
  }, [activeTab, scheduleAutoSync]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0 || !activeTab) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), activeTab]);
      setTabs((all) => all.map((t) => (t.id === next.id ? next : t)));
      void saveTab(next);
      scheduleAutoSync();
      return prev.slice(0, -1);
    });
  }, [activeTab, scheduleAutoSync]);

  // Motor de reproducción: empieza exactamente desde `cursorSlot` (o inicio de bucle si está fuera)
  useEffect(() => {
    if (!isPlaying || !activeTab || totalSlots === 0) {
      setPlayingSlot(null);
      return;
    }

    const stepBeats = 0.5;
    const effectiveBpm = Math.max(20, (activeTab.metadata.bpm * speedPercent) / 100);
    const stepMs = (60_000 / effectiveBpm) * stepBeats;

    const loopStart = loopEnabled ? loopRange.startSlot : 0;
    const loopEnd = loopEnabled
      ? Math.min(loopRange.endSlot, totalSlots - 1)
      : totalSlots - 1;

    let currentSlot = cursorSlot;
    if (loopEnabled) {
      if (currentSlot < loopStart || currentSlot > loopEnd) {
        currentSlot = loopStart;
      }
    } else if (currentSlot >= totalSlots - 1) {
      currentSlot = 0;
    }

    const tick = () => {
      const measureIdx = Math.floor(currentSlot / slotsPerMeasure);
      const beat = (currentSlot % slotsPerMeasure) * 0.5;
      const measure = activeTab.measures[measureIdx];

      if (!measure) {
        setIsPlaying(false);
        return;
      }

      setPlayingSlot(currentSlot);
      setCursorSlot(currentSlot);

      const notesAtSlot = measure.notes.filter(
        (n) => n.fret !== null && Math.abs(n.beat - beat) < 0.12,
      );
      for (const note of notesAtSlot) {
        if (note.fret !== null) {
          const durSec = Math.max(0.45, (60 / effectiveBpm) * note.duration * 1.4);
          audioEngine.playPosition(note.string, note.fret, activeTab.metadata.tuning, durSec);
        }
      }

      currentSlot += 1;
      if (currentSlot > loopEnd) {
        if (loopEnabled) {
          currentSlot = loopStart;
        } else {
          setIsPlaying(false);
        }
      }
    };

    tick();
    const timer = window.setInterval(tick, stepMs);
    return () => window.clearInterval(timer);
    // cursorSlot intencionalmente leído solo al iniciar reproducción
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isPlaying,
    activeTab,
    speedPercent,
    loopEnabled,
    loopRange.startSlot,
    loopRange.endSlot,
    slotsPerMeasure,
    totalSlots,
  ]);

  const handleSelectSingleNote = (
    measureIndex: number,
    note: TabNote,
    globalSlot: number,
  ) => {
    setSelectedNoteRefs([{ measureIndex, noteId: note.id }]);
    setCursorSlot(globalSlot);
    if (note.fret !== null && activeTab) {
      audioEngine.playPosition(note.string, note.fret, activeTab.metadata.tuning, 1.3);
    }
  };

  const handleToggleMultiNote = (
    measureIndex: number,
    note: TabNote,
    globalSlot: number,
  ) => {
    setCursorSlot(globalSlot);
    setSelectedNoteRefs((prev) => {
      const exists = prev.some(
        (r) => r.measureIndex === measureIndex && r.noteId === note.id,
      );
      if (exists) {
        return prev.filter(
          (r) => !(r.measureIndex === measureIndex && r.noteId === note.id),
        );
      }
      if (prev.length >= 6) {
        showToast('Máximo 6 notas simultáneas en el diapasón.', 'info');
        return prev;
      }
      return [...prev, { measureIndex, noteId: note.id }];
    });
    // Abrir diapasón automáticamente al activar selección múltiple para ver los colores
    setShowFretboard(true);
    if (note.fret !== null && activeTab) {
      audioEngine.playPosition(note.string, note.fret, activeTab.metadata.tuning, 1.2);
    }
  };

  const handleCellInsert = (
    measureIndex: number,
    stringNumber: GuitarStringNumber,
    beat: number,
    globalSlot: number,
  ) => {
    if (!activeTab) return;
    const newId = `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const info = positionToNote(stringNumber, 0, activeTab.metadata.tuning);
    const newNote: TabNote = {
      id: newId,
      string: stringNumber,
      fret: 0,
      beat,
      duration: 0.5,
      noteName: info.noteName,
      octave: info.octave,
    };

    commitActiveTab((doc) => ({
      ...doc,
      measures: doc.measures.map((m, idx) =>
        idx === measureIndex
          ? {
              ...m,
              notes: [...m.notes, newNote].sort((a, b) => a.beat - b.beat || a.string - b.string),
            }
          : m,
      ),
    }));

    setSelectedNoteRefs([{ measureIndex, noteId: newId }]);
    setCursorSlot(globalSlot);
    audioEngine.playPosition(stringNumber, 0, activeTab.metadata.tuning, 1.1);
  };

  const handleUpdateNoteFret = useCallback(
    (measureIndex: number, noteId: string, fret: number | null) => {
      commitActiveTab((doc) => ({
        ...doc,
        measures: doc.measures.map((m, idx) =>
          idx === measureIndex
            ? {
                ...m,
                notes: m.notes.map((n) => (n.id === noteId ? { ...n, fret } : n)),
              }
            : m,
        ),
      }));
      if (fret !== null && activeTab) {
        const m = activeTab.measures[measureIndex];
        const target = m?.notes.find((n) => n.id === noteId);
        if (target) {
          audioEngine.playPosition(target.string, fret, activeTab.metadata.tuning, 1.1);
        }
      }
    },
    [commitActiveTab, activeTab],
  );

  const handleDeleteNote = useCallback(
    (measureIndex: number, noteId: string) => {
      commitActiveTab((doc) => ({
        ...doc,
        measures: doc.measures.map((m, idx) =>
          idx === measureIndex
            ? { ...m, notes: m.notes.filter((n) => n.id !== noteId) }
            : m,
        ),
      }));
      setSelectedNoteRefs([]);
    },
    [commitActiveTab],
  );

  const handleSaveFretboardPosition = (stringNumber: GuitarStringNumber, fret: number) => {
    if (!primarySelectedRef || !activeTab) return;
    commitActiveTab((doc) => ({
      ...doc,
      measures: doc.measures.map((m, idx) => {
        if (idx !== primarySelectedRef.measureIndex) return m;
        return {
          ...m,
          notes: m.notes.map((n) =>
            n.id === primarySelectedRef.noteId
              ? { ...n, string: stringNumber, fret, uncertain: false }
              : n,
          ),
        };
      }),
    }));
    audioEngine.playPosition(stringNumber, fret, activeTab.metadata.tuning, 1.3);
    showToast(`Posición guardada: C${stringNumber} · Traste ${fret}`);
  };

  const handleUpdateMeasureChord = (measureIndex: number, chord: string) => {
    commitActiveTab(
      (doc) => ({
        ...doc,
        measures: doc.measures.map((m, idx) =>
          idx === measureIndex ? { ...m, chord: chord || undefined } : m,
        ),
      }),
      false,
    );
  };

  const handleAddMeasure = () => {
    commitActiveTab((doc) => ({
      ...doc,
      measures: [
        ...doc.measures,
        {
          id: `m-new-${Date.now()}`,
          index: doc.measures.length,
          notes: [],
        },
      ],
    }));
  };

  const handleUpdateMetadata = (patch: Partial<TabDocument['metadata']>) => {
    commitActiveTab((doc) => ({
      ...doc,
      metadata: { ...doc.metadata, ...patch },
    }));
  };

  // Pegar captura globalmente con Ctrl+V (Win+Shift+S)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            setIsPlaying(false);
            setPastedImageFile(file);
            setView('scanner');
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Atajos de teclado
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (view !== 'editor') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLoopEnabled((l) => !l);
      } else if (e.key === 'Escape' && selectedNoteRefs.length > 1) {
        setSelectedNoteRefs([]);
      } else if (
        editMode &&
        (e.key === 'Delete' || e.key === 'Backspace') &&
        primarySelectedRef
      ) {
        e.preventDefault();
        handleDeleteNote(primarySelectedRef.measureIndex, primarySelectedRef.noteId);
      } else if (editMode && /^[0-9]$/.test(e.key) && primarySelectedRef) {
        e.preventDefault();
        const digit = Number(e.key);
        const now = Date.now();
        const prev = lastDigitPressRef.current;
        let nextFret = digit;
        if (prev && now - prev.time < 650 && prev.digit >= 1 && prev.digit <= 2) {
          const combined = prev.digit * 10 + digit;
          if (combined <= 24) nextFret = combined;
        }
        lastDigitPressRef.current = { digit, time: now };
        handleUpdateNoteFret(primarySelectedRef.measureIndex, primarySelectedRef.noteId, nextFret);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    view,
    editMode,
    primarySelectedRef,
    selectedNoteRefs.length,
    handleUndo,
    handleRedo,
    handleDeleteNote,
    handleUpdateNoteFret,
  ]);

  const handleExtractedTab = (doc: TabDocument, summary: string) => {
    setTabs((prev) => [doc, ...prev]);
    setActiveTabId(doc.id);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedNoteRefs([]);
    setCursorSlot(0);
    const spm = Math.max(4, doc.metadata.timeSignature.beats * 2);
    setLoopRange({ startSlot: 0, endSlot: Math.max(0, doc.measures.length * spm - 1) });
    void saveTab(doc);
    scheduleAutoSync();
    setView('editor');
    showToast(summary, 'ok');
  };

  const handleCreateBlankTab = () => {
    const now = new Date().toISOString();
    const blank: TabDocument = {
      id: `tab-${Date.now()}`,
      schemaVersion: 1,
      metadata: {
        title: 'Nueva tablatura (3/4)',
        tuning: [...STANDARD_TUNING],
        timeSignature: { beats: 3, beatValue: 4 },
        bpm: 96,
        createdAt: now,
        updatedAt: now,
      },
      measures: [
        { id: `m-${Date.now()}-1`, index: 0, chord: 'Em', notes: [] },
        { id: `m-${Date.now()}-2`, index: 1, chord: 'Am', notes: [] },
        { id: `m-${Date.now()}-3`, index: 2, chord: 'B7', notes: [] },
        { id: `m-${Date.now()}-4`, index: 3, chord: 'Em', notes: [] },
      ],
    };
    setTabs((prev) => [blank, ...prev]);
    setActiveTabId(blank.id);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedNoteRefs([]);
    setCursorSlot(0);
    setEditMode(true);
    void saveTab(blank);
    scheduleAutoSync();
    setView('editor');
  };

  const handleDeleteTab = (id: string) => {
    setTabs((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) return prev;
      if (activeTabId === id) {
        setActiveTabId(remaining[0].id);
        setSelectedNoteRefs([]);
        setCursorSlot(0);
      }
      return remaining;
    });
    void deleteTabById(id);
    scheduleAutoSync();
  };

  const handleImportTabs = (incoming: TabDocument[], mode: 'merge' | 'replace') => {
    setTabs((prev) => {
      let next: TabDocument[];
      if (mode === 'replace') {
        next = incoming;
      } else {
        const byId = new Map(prev.map((t) => [t.id, t]));
        for (const item of incoming) byId.set(item.id, item);
        next = Array.from(byId.values());
      }
      void saveAllTabs(next);
      if (incoming[0]) {
        setActiveTabId(incoming[0].id);
        setSelectedNoteRefs([]);
        setCursorSlot(0);
      }
      return next;
    });
    scheduleAutoSync();
  };

  const handleApplyDownloadedTabs = (nextTabs: TabDocument[]) => {
    if (nextTabs.length === 0) return;
    setTabs(nextTabs);
    void saveAllTabs(nextTabs);
    if (!nextTabs.some((t) => t.id === activeTabId)) {
      setActiveTabId(nextTabs[0].id);
      setSelectedNoteRefs([]);
      setCursorSlot(0);
    }
  };

  const handleExportCurrent = () => {
    if (!activeTab) return;
    const blob = new Blob([serializeTabsToJson([activeTab], 'single')], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeTab.metadata.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'tab'}.tabstudio.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Tablatura exportada en JSON.', 'ok');
  };

  const showCompatNotice = !capabilities.webAudio || !capabilities.serviceWorker;
  const headerTitle =
    view === 'scanner'
      ? 'Escanear captura'
      : view === 'library'
        ? 'Biblioteca'
        : activeTab?.metadata.title ?? 'TabStudio';

  return (
    <div className="app-shell">
      {/* Cabecera minimalista de 1 sola fila */}
      <header className="minimal-header">
        <button
          type="button"
          className="btn btn-icon btn-ghost"
          onClick={() => setDrawerOpen(true)}
          title="Abrir menú"
          aria-label="Abrir menú principal"
        >
          <Menu size={20} />
        </button>

        <div className="minimal-header-title" title={headerTitle}>
          {headerTitle}
        </div>

        <div className="minimal-header-right">
          {view === 'editor' && (
            <button
              type="button"
              className={`btn btn-icon btn-sm ${editMode ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => {
                setEditMode((m) => {
                  const next = !m;
                  if (next) setSelectedNoteRefs((refs) => refs.slice(0, 1));
                  return next;
                });
              }}
              title={editMode ? 'Cambiar a modo Ver' : 'Cambiar a modo Editar'}
              aria-label={editMode ? 'Modo Editar activo, cambiar a Ver' : 'Modo Ver activo, cambiar a Editar'}
            >
              {editMode ? <Pencil size={16} /> : <Eye size={17} />}
            </button>
          )}

          <button
            type="button"
            className="btn btn-icon btn-ghost btn-sm sync-icon-btn"
            onClick={() => setSyncModalOpen(true)}
            title={
              isSyncing
                ? 'Sincronizando cambios con GitHub...'
                : syncStatus.kind === 'synced' && syncStatus.lastSyncedAt
                  ? `Sincronizado (${new Date(syncStatus.lastSyncedAt).toLocaleString()})`
                  : syncStatus.kind === 'error'
                    ? `Error: ${syncStatus.errorMessage ?? ''}`
                    : 'Configurar sincronización con GitHub'
            }
            aria-label="Sincronización con GitHub"
          >
            {isSyncing ? <RefreshCw size={16} className="spin" /> : <Cloud size={17} />}
            <span className={`sync-dot-mini ${isSyncing ? 'syncing' : syncStatus.kind}`} />
          </button>
        </div>
      </header>

      {showCompatNotice && (
        <div className="compat-banner" role="status">
          <AlertCircle size={15} />
          <span>
            Modo compatibilidad:
            {!capabilities.webAudio ? ' sin Web Audio.' : ''}
            {!capabilities.serviceWorker ? ' PWA offline limitado.' : ''}
            {' '}Lectura, edición y respaldo JSON disponibles.
          </span>
        </div>
      )}

      <main className={`app-main ${view === 'editor' ? 'has-bottom-player' : ''}`}>
        {view === 'editor' && activeTab && (
          <div className="editor-workspace">
            <TabEditor
              tab={activeTab}
              editMode={editMode}
              selectedNoteRefs={selectedNoteRefs}
              cursorSlot={cursorSlot}
              playingSlot={playingSlot}
              loopEnabled={loopEnabled}
              loopRange={loopRange}
              onCursorSlotChange={setCursorSlot}
              onLoopRangeChange={(range) => {
                setLoopRange(range);
                if (range.endSlot > range.startSlot) {
                  setLoopEnabled(true);
                }
              }}
              onSelectSingleNote={handleSelectSingleNote}
              onToggleMultiNote={handleToggleMultiNote}
              onClearSelection={() => setSelectedNoteRefs([])}
              onCellInsert={handleCellInsert}
              onUpdateNoteFret={handleUpdateNoteFret}
              onDeleteNote={handleDeleteNote}
              onUpdateMeasureChord={handleUpdateMeasureChord}
              onUpdateMetadata={handleUpdateMetadata}
              onAddMeasure={handleAddMeasure}
            />

            {showFretboard && (
              <InteractiveFretboard
                tuning={activeTab.metadata.tuning}
                selectedNotes={selectedNoteItems}
                onSavePosition={handleSaveFretboardPosition}
                onClearSelection={() => setSelectedNoteRefs([])}
              />
            )}
          </div>
        )}

        {view === 'scanner' && (
          <TabScanner
            onExtractedTab={handleExtractedTab}
            incomingPastedFile={pastedImageFile}
            onConsumeIncomingPastedFile={() => setPastedImageFile(null)}
          />
        )}

        {view === 'library' && activeTab && (
          <LibraryPanel
            tabs={tabs}
            activeTabId={activeTab.id}
            storageBackend={storageBackend}
            onSelectTab={(id) => {
              setActiveTabId(id);
              setSelectedNoteRefs([]);
              setCursorSlot(0);
              setUndoStack([]);
              setRedoStack([]);
              setView('editor');
            }}
            onCreateBlankTab={handleCreateBlankTab}
            onDeleteTab={handleDeleteTab}
            onImportTabs={handleImportTabs}
            onOpenGitHubSync={() => setSyncModalOpen(true)}
          />
        )}
      </main>

      {/* Barra inferior fija de reproducción (solo iconos + Bottom Sheet) */}
      {view === 'editor' && activeTab && (
        <BottomPlayerBar
          isPlaying={isPlaying}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          loopEnabled={loopEnabled}
          onToggleLoop={() => setLoopEnabled((l) => !l)}
          showFretboard={showFretboard}
          onToggleFretboard={() => setShowFretboard((v) => !v)}
          editMode={editMode}
          onToggleEditMode={() => {
            setEditMode((m) => {
              const next = !m;
              if (next) setSelectedNoteRefs((refs) => refs.slice(0, 1));
              return next;
            });
          }}
          bpm={activeTab.metadata.bpm}
          onBpmChange={(bpm) => handleUpdateMetadata({ bpm })}
          speedPercent={speedPercent}
          onSpeedChange={setSpeedPercent}
          volume={volume}
          onVolumeChange={(v) => {
            setVolume(v);
            audioEngine.setVolume(v);
          }}
          timbre={timbre}
          onTimbreChange={(t) => {
            setTimbre(t);
            audioEngine.setTimbre(t);
          }}
          audioSupported={capabilities.webAudio}
          timeSignature={activeTab.metadata.timeSignature}
          onTimeSignatureChange={(timeSignature) => handleUpdateMetadata({ timeSignature })}
          tuning={activeTab.metadata.tuning}
          onTuningChange={(tuning) => handleUpdateMetadata({ tuning })}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onExportJson={handleExportCurrent}
          onOpenSync={() => setSyncModalOpen(true)}
        />
      )}

      {/* Menú lateral hamburguesa (Drawer) */}
      <SideDrawer
        open={drawerOpen}
        tabs={tabs}
        activeTabId={activeTabId}
        currentView={view}
        theme={theme}
        syncStatus={syncStatus}
        isSyncing={isSyncing}
        onClose={() => setDrawerOpen(false)}
        onSelectTab={(id) => {
          setIsPlaying(false);
          setActiveTabId(id);
          setSelectedNoteRefs([]);
          setCursorSlot(0);
          setUndoStack([]);
          setRedoStack([]);
          setView('editor');
        }}
        onDeleteTab={handleDeleteTab}
        onOpenScanner={() => {
          setIsPlaying(false);
          setView('scanner');
        }}
        onCreateBlankTab={() => {
          setIsPlaying(false);
          handleCreateBlankTab();
        }}
        onOpenLibrary={() => {
          setIsPlaying(false);
          setView('library');
        }}
        onOpenSync={() => setSyncModalOpen(true)}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      {/* Modal de Sincronización con GitHub */}
      {syncModalOpen && (
        <GitHubSyncModal
          config={syncConfig}
          status={syncStatus}
          tabs={tabs}
          onConfigChange={setSyncConfig}
          onStatusChange={setSyncStatus}
          onApplyDownloadedTabs={handleApplyDownloadedTabs}
          onClose={() => setSyncModalOpen(false)}
        />
      )}

      {/* Toast flotante descartable con swipe */}
      <FloatingToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default App;
