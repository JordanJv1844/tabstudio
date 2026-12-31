import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Guitar,
  ScanLine,
  FolderOpen,
  Sun,
  Moon,
  BookOpen,
  Download,
  AlertCircle,
} from 'lucide-react';
import type {
  AppView,
  GuitarStringNumber,
  LayoutMode,
  TabDocument,
  TabMeasure,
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
import { TabEditor, type SelectedNoteRef } from './components/TabEditor';
import { InteractiveFretboard } from './components/InteractiveFretboard';
import { TabScanner } from './components/TabScanner';
import { LibraryPanel } from './components/LibraryPanel';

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

  // Selección y edición
  const [selectedNoteRef, setSelectedNoteRef] = useState<SelectedNoteRef | null>(null);
  const [undoStack, setUndoStack] = useState<TabDocument[]>([]);
  const [redoStack, setRedoStack] = useState<TabDocument[]>([]);

  // Reproductor y Loop A-B
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedPercent, setSpeedPercent] = useState(100);
  const [loopEnabled, setLoopEnabled] = useState(true);
  const [loopStartMeasure, setLoopStartMeasure] = useState(0);
  const [loopEndMeasure, setLoopEndMeasure] = useState(3);
  const [playingPosition, setPlayingPosition] = useState<{ measureIndex: number; beat: number } | null>(null);
  const [volume, setVolume] = useState(() => audioEngine.getVolume());
  const [timbre, setTimbre] = useState<GuitarTimbre>(() => audioEngine.getTimbre());

  const capabilities = useMemo(() => detectBrowserCapabilities(), []);
  const lastDigitPressRef = useRef<{ digit: number; time: number } | null>(null);

  // Sincronizar tema en <html data-theme="...">
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('tabstudio_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Cargar biblioteca desde IndexedDB (con fallback)
  useEffect(() => {
    let active = true;
    void loadAllTabs().then(({ tabs: loaded, backend }) => {
      if (!active) return;
      setStorageBackend(backend);
      if (loaded.length > 0) {
        setTabs(loaded);
        setActiveTabId(loaded[0].id);
        setLoopStartMeasure(0);
        setLoopEndMeasure(Math.max(0, loaded[0].measures.length - 1));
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

  // Ajustar límites de loop cuando cambia el número de compases
  useEffect(() => {
    if (!activeTab) return;
    const maxIdx = Math.max(0, activeTab.measures.length - 1);
    setLoopStartMeasure((s) => Math.min(s, maxIdx));
    setLoopEndMeasure((e) => Math.min(Math.max(e, 0), maxIdx));
  }, [activeTab?.id, activeTab?.measures.length]);

  const selectedNote: TabNote | null = useMemo(() => {
    if (!activeTab || !selectedNoteRef) return null;
    const m = activeTab.measures[selectedNoteRef.measureIndex];
    return m?.notes.find((n) => n.id === selectedNoteRef.noteId) ?? null;
  }, [activeTab, selectedNoteRef]);

  // Mutación con historial Undo/Redo y guardado automático en IndexedDB
  const commitActiveTab = useCallback(
    (updater: (current: TabDocument) => TabDocument, pushHistory = true) => {
      setTabs((prevTabs) => {
        const current = prevTabs.find((t) => t.id === activeTabId) ?? prevTabs[0];
        if (!current) return prevTabs;
        if (pushHistory) {
          setUndoStack((hist) => [...hist.slice(-(MAX_HISTORY - 1)), current]);
          setRedoStack([]);
        }
        const nextDoc = recomputeTabNotes({
          ...updater(current),
          metadata: {
            ...updater(current).metadata,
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

  // Motor de reproducción paso a paso (corcheas) con Loop A-B
  useEffect(() => {
    if (!isPlaying || !activeTab) {
      setPlayingPosition(null);
      return;
    }

    const beatsPerMeasure = activeTab.metadata.timeSignature.beats;
    const stepBeats = 0.5;
    const effectiveBpm = Math.max(20, (activeTab.metadata.bpm * speedPercent) / 100);
    const stepMs = (60_000 / effectiveBpm) * stepBeats;

    const startM = loopEnabled ? loopStartMeasure : 0;
    const endM = loopEnabled
      ? Math.min(loopEndMeasure, activeTab.measures.length - 1)
      : activeTab.measures.length - 1;

    let currentM = startM;
    let currentBeat = 0;

    const tick = () => {
      const measure = activeTab.measures[currentM];
      if (!measure) {
        setIsPlaying(false);
        return;
      }

      setPlayingPosition({ measureIndex: currentM, beat: currentBeat });

      // Disparar todas las notas que caen en este beat
      const notesAtBeat = measure.notes.filter(
        (n) => n.fret !== null && Math.abs(n.beat - currentBeat) < 0.12,
      );
      for (const note of notesAtBeat) {
        if (note.fret !== null) {
          const durSec = Math.max(0.45, (60 / effectiveBpm) * note.duration * 1.4);
          audioEngine.playPosition(note.string, note.fret, activeTab.metadata.tuning, durSec);
        }
      }

      // Avanzar cursor
      currentBeat += stepBeats;
      if (currentBeat >= beatsPerMeasure - 0.01) {
        currentBeat = 0;
        currentM += 1;
        if (currentM > endM) {
          if (loopEnabled) {
            currentM = startM;
          } else {
            setIsPlaying(false);
          }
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
    loopStartMeasure,
    loopEndMeasure,
  ]);

  // Handlers de edición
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

  const handleUpdateNoteDuration = (measureIndex: number, noteId: string, duration: number) => {
    commitActiveTab((doc) => ({
      ...doc,
      measures: doc.measures.map((m, idx) =>
        idx === measureIndex
          ? {
              ...m,
              notes: m.notes.map((n) => (n.id === noteId ? { ...n, duration } : n)),
            }
          : m,
      ),
    }));
  };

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

  const handleDuplicateMeasure = (measureIndex: number) => {
    commitActiveTab((doc) => {
      const source = doc.measures[measureIndex];
      if (!source) return doc;
      const cloned: TabMeasure = {
        ...source,
        id: `m-dup-${Date.now()}`,
        notes: source.notes.map((n, i) => ({
          ...n,
          id: `n-dup-${Date.now()}-${i}`,
        })),
      };
      const next = [...doc.measures];
      next.splice(measureIndex + 1, 0, cloned);
      return { ...doc, measures: next };
    });
  };

  const handleDeleteMeasure = (measureIndex: number) => {
    commitActiveTab((doc) => {
      if (doc.measures.length <= 1) return doc;
      return {
        ...doc,
        measures: doc.measures.filter((_, idx) => idx !== measureIndex),
      };
    });
    setSelectedNoteRef(null);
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

  // Atajos de teclado para laptop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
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
          if (combined <= 24) {
            nextFret = combined;
          }
        }
        lastDigitPressRef.current = { digit, time: now };
        handleUpdateNoteFret(selectedNoteRef.measureIndex, selectedNoteRef.noteId, nextFret);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, selectedNoteRef, handleUndo, handleRedo, handleDeleteNote, handleUpdateNoteFret]);

  // Handlers de Escáner y Biblioteca
  const handleConfirmScannedTab = (doc: TabDocument) => {
    setTabs((prev) => [doc, ...prev]);
    setActiveTabId(doc.id);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedNoteRef(null);
    setLoopStartMeasure(0);
    setLoopEndMeasure(Math.max(0, doc.measures.length - 1));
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
        for (const item of incoming) {
          byId.set(item.id, item);
        }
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

  const handleQuickExportCurrent = () => {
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
          <div>
            <span className="brand-title">TabStudio</span>
            <span className="brand-sub">Tablaturas · Escáner · Diapasón</span>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Vistas principales">
          <button
            type="button"
            className={`nav-tab ${view === 'editor' ? 'active' : ''}`}
            onClick={() => setView('editor')}
          >
            <Guitar size={15} />
            Editor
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
            Escáner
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
          {view === 'editor' && (
            <>
              <button
                type="button"
                className={`btn btn-sm ${layoutMode === 'stand' ? 'btn-primary' : ''}`}
                onClick={() => setLayoutMode((m) => (m === 'auto' ? 'stand' : 'auto'))}
                title="Alternar vista de atril digital con compases amplios"
              >
                <BookOpen size={14} />
                Atril
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleQuickExportCurrent}
                title="Exportar esta tablatura en JSON"
              >
                <Download size={14} />
                JSON
              </button>
            </>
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
            Modo compatibilidad activo:
            {!capabilities.webAudio ? ' Web Audio no disponible (solo lectura visual).' : ''}
            {!capabilities.serviceWorker ? ' PWA offline limitado en este navegador.' : ''}
            {' '}La lectura, edición y respaldo/importación JSON funcionan con normalidad.
          </span>
        </div>
      )}

      <main className="app-main">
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
              loopStartMeasure={loopStartMeasure}
              loopEndMeasure={loopEndMeasure}
              totalMeasures={activeTab.measures.length}
              onLoopRangeChange={(s, e) => {
                setLoopStartMeasure(s);
                setLoopEndMeasure(e);
              }}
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
              onAddMeasure={handleAddMeasure}
            />

            <TabEditor
              tab={activeTab}
              selectedNoteRef={selectedNoteRef}
              playingPosition={playingPosition}
              loopEnabled={loopEnabled}
              loopStartMeasure={loopStartMeasure}
              loopEndMeasure={loopEndMeasure}
              onSelectNote={handleSelectNote}
              onCellClick={handleCellClick}
              onUpdateNoteFret={handleUpdateNoteFret}
              onUpdateNoteDuration={handleUpdateNoteDuration}
              onDeleteNote={handleDeleteNote}
              onUpdateMeasureChord={handleUpdateMeasureChord}
              onDuplicateMeasure={handleDuplicateMeasure}
              onDeleteMeasure={handleDeleteMeasure}
              onUpdateMetadata={handleUpdateMetadata}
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
          <TabScanner onConfirmScannedTab={handleConfirmScannedTab} />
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
          />
        )}
      </main>
    </div>
  );
}

export default App;
