import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Guitar,
  ScanLine,
  FolderOpen,
  Sun,
  Moon,
  BookOpen,
  AlertCircle,
  CheckCircle2,
  X,
  Cloud,
} from 'lucide-react';
import type {
  AppView,
  GuitarStringNumber,
  LayoutMode,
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
import { TransportBar } from './components/TransportBar';
import {
  TabEditor,
  type LoopSlotRange,
  type SelectedNoteRef,
} from './components/TabEditor';
import { InteractiveFretboard } from './components/InteractiveFretboard';
import { TabScanner } from './components/TabScanner';
import { LibraryPanel } from './components/LibraryPanel';
import {
  GitHubSyncModal,
  type SyncStatusState,
} from './components/GitHubSyncModal';
import {
  loadSyncConfig,
  type GitHubSyncConfig,
} from './storage/githubGistSync';

const MAX_HISTORY = 40;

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
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('auto');
  const [tabs, setTabs] = useState<TabDocument[]>(() => createInitialSampleTabs());
  const [activeTabId, setActiveTabId] = useState<string>(() => createInitialSampleTabs()[0].id);
  const [storageBackend, setStorageBackend] = useState<'indexeddb' | 'localstorage' | 'memory'>('indexeddb');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [pastedImageFile, setPastedImageFile] = useState<File | null>(null);

  // Sincronización privada opcional con GitHub Gists (offline-first)
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncConfig, setSyncConfig] = useState<GitHubSyncConfig>(() => loadSyncConfig());
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>(() => {
    const cfg = loadSyncConfig();
    if (cfg.token && cfg.gistId && cfg.lastSyncedAt) {
      return { kind: 'synced', lastSyncedAt: cfg.lastSyncedAt, errorMessage: null };
    }
    return { kind: 'unconfigured', lastSyncedAt: null, errorMessage: null };
  });

  // Selección y edición
  const [selectedNoteRef, setSelectedNoteRef] = useState<SelectedNoteRef | null>(null);
  const [undoStack, setUndoStack] = useState<TabDocument[]>([]);
  const [redoStack, setRedoStack] = useState<TabDocument[]>([]);

  // Reproductor y Loop A-B por rango continuo de slots
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedPercent, setSpeedPercent] = useState(100);
  const [loopEnabled, setLoopEnabled] = useState(true);
  const [loopRange, setLoopRange] = useState<LoopSlotRange>({ startSlot: 0, endSlot: 11 });
  const [playingSlot, setPlayingSlot] = useState<number | null>(null);
  const [volume, setVolume] = useState(() => audioEngine.getVolume());
  const [timbre, setTimbre] = useState<GuitarTimbre>(() => audioEngine.getTimbre());

  const capabilities = useMemo(() => detectBrowserCapabilities(), []);
  const lastDigitPressRef = useRef<{ digit: number; time: number } | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('tabstudio_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    let active = true;
    void loadAllTabs().then(({ tabs: loaded, backend }) => {
      if (!active) return;
      setStorageBackend(backend);
      if (loaded.length > 0) {
        setTabs(loaded);
        setActiveTabId(loaded[0].id);
        const slotsPerMeasure = Math.max(4, loaded[0].metadata.timeSignature.beats * 2);
        setLoopRange({
          startSlot: 0,
          endSlot: Math.max(0, loaded[0].measures.length * slotsPerMeasure - 1),
        });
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
    setLoopRange((prev) => ({
      startSlot: Math.min(prev.startSlot, maxSlot),
      endSlot: Math.min(Math.max(prev.endSlot, prev.startSlot), maxSlot),
    }));
  }, [activeTab?.id, totalSlots]);

  const selectedNote: TabNote | null = useMemo(() => {
    if (!activeTab || !selectedNoteRef) return null;
    const m = activeTab.measures[selectedNoteRef.measureIndex];
    return m?.notes.find((n) => n.id === selectedNoteRef.noteId) ?? null;
  }, [activeTab, selectedNoteRef]);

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
    },
    [activeTabId],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0 || !activeTab) return prev;
      const previous = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-(MAX_HISTORY - 1)), activeTab]);
      setTabs((all) => all.map((t) => (t.id === previous.id ? previous : t)));
      void saveTab(previous);
      return prev.slice(0, -1);
    });
  }, [activeTab]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0 || !activeTab) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), activeTab]);
      setTabs((all) => all.map((t) => (t.id === next.id ? next : t)));
      void saveTab(next);
      return prev.slice(0, -1);
    });
  }, [activeTab]);

  // Motor de reproducción continuo por slot con Loop A-B exacto
  useEffect(() => {
    if (!isPlaying || !activeTab || totalSlots === 0) {
      setPlayingSlot(null);
      return;
    }

    const stepBeats = 0.5;
    const effectiveBpm = Math.max(20, (activeTab.metadata.bpm * speedPercent) / 100);
    const stepMs = (60_000 / effectiveBpm) * stepBeats;

    const startSlot = loopEnabled ? loopRange.startSlot : 0;
    const endSlot = loopEnabled
      ? Math.min(loopRange.endSlot, totalSlots - 1)
      : totalSlots - 1;

    let currentSlot = startSlot;

    const tick = () => {
      const measureIdx = Math.floor(currentSlot / slotsPerMeasure);
      const beat = (currentSlot % slotsPerMeasure) * 0.5;
      const measure = activeTab.measures[measureIdx];

      if (!measure) {
        setIsPlaying(false);
        return;
      }

      setPlayingSlot(currentSlot);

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
      if (currentSlot > endSlot) {
        if (loopEnabled) {
          currentSlot = startSlot;
        } else {
          setIsPlaying(false);
        }
      }
    };

    tick();
    const timer = window.setInterval(tick, stepMs);
    return () => window.clearInterval(timer);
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

  const handleSelectNote = (measureIndex: number, note: TabNote) => {
    setSelectedNoteRef({ measureIndex, noteId: note.id });
    if (note.fret !== null && activeTab) {
      audioEngine.playPosition(note.string, note.fret, activeTab.metadata.tuning, 1.3);
    }
  };

  const handleCellClick = (
    measureIndex: number,
    stringNumber: GuitarStringNumber,
    beat: number,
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

    setSelectedNoteRef({ measureIndex, noteId: newId });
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
      setSelectedNoteRef(null);
    },
    [commitActiveTab],
  );

  const handleSaveFretboardPosition = (stringNumber: GuitarStringNumber, fret: number) => {
    if (!selectedNoteRef || !activeTab) return;
    commitActiveTab((doc) => ({
      ...doc,
      measures: doc.measures.map((m, idx) => {
        if (idx !== selectedNoteRef.measureIndex) return m;
        return {
          ...m,
          notes: m.notes.map((n) =>
            n.id === selectedNoteRef.noteId
              ? { ...n, string: stringNumber, fret, uncertain: false }
              : n,
          ),
        };
      }),
    }));
    audioEngine.playPosition(stringNumber, fret, activeTab.metadata.tuning, 1.3);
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

  // Pegar captura globalmente con Ctrl+V (Win+Shift+S) desde cualquier pestaña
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
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNoteRef) {
        e.preventDefault();
        handleDeleteNote(selectedNoteRef.measureIndex, selectedNoteRef.noteId);
      } else if (/^[0-9]$/.test(e.key) && selectedNoteRef) {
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
        handleUpdateNoteFret(selectedNoteRef.measureIndex, selectedNoteRef.noteId, nextFret);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, selectedNoteRef, handleUndo, handleRedo, handleDeleteNote, handleUpdateNoteFret]);

  const handleExtractedTab = (doc: TabDocument, summary: string) => {
    setTabs((prev) => [doc, ...prev]);
    setActiveTabId(doc.id);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedNoteRef(null);
    const spm = Math.max(4, doc.metadata.timeSignature.beats * 2);
    setLoopRange({ startSlot: 0, endSlot: Math.max(0, doc.measures.length * spm - 1) });
    setStatusBanner(summary);
    void saveTab(doc);
    setView('editor');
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
    setSelectedNoteRef(null);
    void saveTab(blank);
    setView('editor');
  };

  const handleDeleteTab = (id: string) => {
    setTabs((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) return prev;
      if (activeTabId === id) {
        setActiveTabId(remaining[0].id);
        setSelectedNoteRef(null);
      }
      return remaining;
    });
    void deleteTabById(id);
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
        setSelectedNoteRef(null);
      }
      return next;
    });
  };

  const handleApplyDownloadedTabs = (nextTabs: TabDocument[]) => {
    if (nextTabs.length === 0) return;
    setTabs(nextTabs);
    void saveAllTabs(nextTabs);
    if (!nextTabs.some((t) => t.id === activeTabId)) {
      setActiveTabId(nextTabs[0].id);
      setSelectedNoteRef(null);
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
  };

  const showCompatNotice = !capabilities.webAudio || !capabilities.serviceWorker;

  return (
    <div className="app-shell" data-layout={layoutMode}>
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Guitar size={18} />
          </span>
          <span className="brand-title">TabStudio</span>
        </div>

        <nav className="nav-tabs" aria-label="Vistas principales">
          <button
            type="button"
            className={`nav-tab ${view === 'editor' ? 'active' : ''}`}
            onClick={() => setView('editor')}
          >
            <Guitar size={15} />
            Tablatura
          </button>
          <button
            type="button"
            className={`nav-tab ${view === 'scanner' ? 'active' : ''}`}
            onClick={() => {
              setIsPlaying(false);
              setView('scanner');
            }}
          >
            <ScanLine size={15} />
            Escanear
          </button>
          <button
            type="button"
            className={`nav-tab ${view === 'library' ? 'active' : ''}`}
            onClick={() => {
              setIsPlaying(false);
              setView('library');
            }}
          >
            <FolderOpen size={15} />
            Biblioteca ({tabs.length})
          </button>
        </nav>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-sm sync-header-btn"
            onClick={() => setSyncModalOpen(true)}
            title={
              syncStatus.kind === 'synced' && syncStatus.lastSyncedAt
                ? `Sincronizado con GitHub (${new Date(syncStatus.lastSyncedAt).toLocaleString()})`
                : syncStatus.kind === 'error'
                  ? `Error de sincronización: ${syncStatus.errorMessage ?? ''}`
                  : 'Sincronizar biblioteca con GitHub Gists'
            }
          >
            <Cloud size={14} />
            <span>Sincronizar</span>
            <span className={`sync-dot ${syncStatus.kind}`} aria-hidden="true" />
          </button>

          {view === 'editor' && (
            <button
              type="button"
              className={`btn btn-sm ${layoutMode === 'stand' ? 'btn-primary' : ''}`}
              onClick={() => setLayoutMode((m) => (m === 'auto' ? 'stand' : 'auto'))}
              title="Vista de atril digital"
            >
              <BookOpen size={14} />
              Atril
            </button>
          )}
          <button
            type="button"
            className="btn btn-icon btn-sm"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            aria-label="Cambiar tema"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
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

      <main className="app-main">
        {statusBanner && view === 'editor' && (
          <div className="status-toast" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <CheckCircle2 size={16} style={{ color: 'var(--accent-same)' }} />
              <span>{statusBanner}</span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setStatusBanner(null)}
              aria-label="Cerrar aviso"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {view === 'editor' && activeTab && (
          <div className="editor-workspace">
            <TransportBar
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              bpm={activeTab.metadata.bpm}
              onBpmChange={(bpm) => handleUpdateMetadata({ bpm })}
              speedPercent={speedPercent}
              onSpeedChange={setSpeedPercent}
              loopEnabled={loopEnabled}
              onToggleLoop={() => setLoopEnabled((l) => !l)}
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
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onExportJson={handleExportCurrent}
            />

            <TabEditor
              tab={activeTab}
              selectedNoteRef={selectedNoteRef}
              playingSlot={playingSlot}
              loopEnabled={loopEnabled}
              loopRange={loopRange}
              onLoopRangeChange={setLoopRange}
              onSelectNote={handleSelectNote}
              onCellClick={handleCellClick}
              onUpdateNoteFret={handleUpdateNoteFret}
              onDeleteNote={handleDeleteNote}
              onUpdateMeasureChord={handleUpdateMeasureChord}
              onUpdateMetadata={handleUpdateMetadata}
              onAddMeasure={handleAddMeasure}
              onPreviewNote={(note) => {
                if (note.fret !== null) {
                  audioEngine.playPosition(note.string, note.fret, activeTab.metadata.tuning, 1.3);
                }
              }}
            />

            <InteractiveFretboard
              tuning={activeTab.metadata.tuning}
              selectedNote={selectedNote}
              selectedMeasureIndex={selectedNoteRef?.measureIndex ?? null}
              onSavePosition={handleSaveFretboardPosition}
            />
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
              setSelectedNoteRef(null);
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
    </div>
  );
}

export default App;
