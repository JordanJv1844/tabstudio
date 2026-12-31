import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  ScanLine,
  ArrowLeft,
  ArrowRight,
  Trash2,
  CheckCircle2,
  Sparkles,
  Plus,
  AlertTriangle,
} from 'lucide-react';
import type {
  GuitarStringNumber,
  TabDocument,
  TabMeasure,
  TabNote,
  TimeSignature,
} from '../types/tab';
import {
  generateSampleSongsterrImage,
  scanTabImage,
  type ScanImageResult,
  type ScannerImageItem,
} from '../engine/tabScanner';
import {
  positionToNote,
  STANDARD_TUNING,
  TUNING_PRESETS,
} from '../engine/guitarTheory';
import { audioEngine } from '../engine/audioEngine';

interface TabScannerProps {
  onConfirmScannedTab: (doc: TabDocument) => void;
}

export function TabScanner({ onConfirmScannedTab }: TabScannerProps) {
  const [images, setImages] = useState<ScannerImageItem[]>([]);
  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [scanResults, setScanResults] = useState<Record<string, ScanImageResult>>({});
  const [draftMeasures, setDraftMeasures] = useState<TabMeasure[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [onlyUncertain, setOnlyUncertain] = useState(false);
  const [title, setTitle] = useState('Tablatura escaneada');
  const [bpm, setBpm] = useState(96);
  const [timeSignature, setTimeSignature] = useState<TimeSignature>({ beats: 3, beatValue: 4 });
  const [tuningId, setTuningId] = useState('standard');

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTuning =
    TUNING_PRESETS.find((p) => p.id === tuningId)?.notes ?? STANDARD_TUNING;
  const activeImage = images.find((img) => img.id === activeImageId) ?? images[0] ?? null;
  const activeScan = activeImage ? scanResults[activeImage.id] : undefined;

  // Dibujar vista previa recortada + overlay de detección (6 cuerdas, compases, notas)
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !activeImage) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      const sx = Math.floor(activeImage.crop.left * img.naturalWidth);
      const sy = Math.floor(activeImage.crop.top * img.naturalHeight);
      const sw = Math.max(
        16,
        Math.floor((activeImage.crop.right - activeImage.crop.left) * img.naturalWidth),
      );
      const sh = Math.max(
        16,
        Math.floor((activeImage.crop.bottom - activeImage.crop.top) * img.naturalHeight),
      );

      const maxW = 1100;
      const scale = sw > maxW ? maxW / sw : 1;
      const w = Math.max(16, Math.round(sw * scale));
      const h = Math.max(16, Math.round(sh * scale));

      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);

      if (activeScan && activeScan.overlay.croppedWidth === w) {
        // Líneas de cuerdas detectadas
        ctx.strokeStyle = 'rgba(91, 143, 185, 0.55)';
        ctx.lineWidth = 1;
        for (const group of activeScan.overlay.staffGroups) {
          for (const ly of group) {
            ctx.beginPath();
            ctx.moveTo(0, ly);
            ctx.lineTo(w, ly);
            ctx.stroke();
          }
        }

        // Barras de compás detectadas
        ctx.strokeStyle = 'rgba(200, 155, 92, 0.8)';
        ctx.lineWidth = 2;
        for (const bx of activeScan.overlay.barlinesX) {
          ctx.beginPath();
          ctx.moveTo(bx, 0);
          ctx.lineTo(bx, h);
          ctx.stroke();
        }

        // Cajas de números detectados
        for (const box of activeScan.overlay.noteBoxes) {
          ctx.strokeStyle =
            box.fret === null ? 'rgba(196, 109, 109, 0.95)' : 'rgba(111, 163, 136, 0.9)';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(box.x - 2, box.y - 2, box.w + 4, box.h + 4);
        }
      }
    };
    img.src = activeImage.dataUrl;
  }, [activeImage, activeScan]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const loaded: ScannerImageItem[] = [];

    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith('image/')) continue;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });

      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const im = new Image();
        im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight });
        im.onerror = () => resolve({ w: 800, h: 300 });
        im.src = dataUrl;
      });

      loaded.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        dataUrl,
        width: dims.w,
        height: dims.h,
        crop: { top: 0.05, bottom: 0.95, left: 0.02, right: 0.98 },
      });
    }

    if (loaded.length > 0) {
      setImages((prev) => [...prev, ...loaded]);
      setActiveImageId((prev) => prev ?? loaded[0].id);
    }
  };

  const handleLoadSample = () => {
    const sample = generateSampleSongsterrImage();
    setImages((prev) => [...prev, sample]);
    setActiveImageId(sample.id);
    setTitle('Vals de ejemplo (escaneado 3/4)');
  };

  const moveImage = (id: string, dir: -1 | 1) => {
    setImages((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const removeImage = (id: string) => {
    setImages((prev) => prev.filter((item) => item.id !== id));
    setScanResults((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (activeImageId === id) {
      setActiveImageId(null);
    }
  };

  const updateCrop = (field: 'top' | 'bottom' | 'left' | 'right', value: number) => {
    if (!activeImage) return;
    setImages((prev) =>
      prev.map((item) => {
        if (item.id !== activeImage.id) return item;
        const nextCrop = { ...item.crop, [field]: value };
        if (nextCrop.bottom - nextCrop.top < 0.1) return item;
        if (nextCrop.right - nextCrop.left < 0.1) return item;
        return { ...item, crop: nextCrop };
      }),
    );
  };

  const runScanAll = async () => {
    if (images.length === 0) return;
    setIsScanning(true);
    try {
      const nextResults: Record<string, ScanImageResult> = {};
      const combinedMeasures: TabMeasure[] = [];

      for (const img of images) {
        const res = await scanTabImage(img, {
          tuning: activeTuning,
          timeSignature,
          startMeasureIndex: combinedMeasures.length,
        });
        nextResults[img.id] = res;
        combinedMeasures.push(...res.measures);
      }

      setScanResults(nextResults);
      setDraftMeasures(combinedMeasures);
    } finally {
      setIsScanning(false);
    }
  };

  const updateDraftNote = (
    measureId: string,
    noteId: string,
    patch: Partial<Pick<TabNote, 'string' | 'fret' | 'beat' | 'duration'>>,
  ) => {
    setDraftMeasures((prev) =>
      prev.map((m) => {
        if (m.id !== measureId) return m;
        return {
          ...m,
          notes: m.notes.map((n) => {
            if (n.id !== noteId) return n;
            const nextString = patch.string ?? n.string;
            const nextFret = patch.fret !== undefined ? patch.fret : n.fret;
            let noteName = '?';
            let octave: number | null = null;
            if (nextFret !== null) {
              const info = positionToNote(nextString, nextFret, activeTuning);
              noteName = info.noteName;
              octave = info.octave;
            }
            return {
              ...n,
              ...patch,
              string: nextString,
              fret: nextFret,
              noteName,
              octave,
              uncertain: nextFret === null,
            };
          }),
        };
      }),
    );
  };

  const deleteDraftNote = (measureId: string, noteId: string) => {
    setDraftMeasures((prev) =>
      prev.map((m) =>
        m.id === measureId ? { ...m, notes: m.notes.filter((n) => n.id !== noteId) } : m,
      ),
    );
  };

  const addDraftNote = (measureId: string) => {
    setDraftMeasures((prev) =>
      prev.map((m) => {
        if (m.id !== measureId) return m;
        const info = positionToNote(1, 0, activeTuning);
        const newNote: TabNote = {
          id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          string: 1,
          fret: 0,
          beat: 0,
          duration: 0.5,
          noteName: info.noteName,
          octave: info.octave,
          uncertain: false,
        };
        return { ...m, notes: [...m.notes, newNote] };
      }),
    );
  };

  const updateDraftMeasureChord = (measureId: string, chord: string) => {
    setDraftMeasures((prev) =>
      prev.map((m) => (m.id === measureId ? { ...m, chord: chord || undefined } : m)),
    );
  };

  const uncertainTotal = draftMeasures.reduce(
    (acc, m) => acc + m.notes.filter((n) => n.uncertain || n.fret === null).length,
    0,
  );

  const handleConfirm = () => {
    if (draftMeasures.length === 0) return;
    const now = new Date().toISOString();
    const doc: TabDocument = {
      id: `tab-${Date.now()}`,
      schemaVersion: 1,
      metadata: {
        title: title.trim() || 'Tablatura escaneada',
        tuning: [...activeTuning],
        timeSignature,
        bpm,
        createdAt: now,
        updatedAt: now,
      },
      measures: draftMeasures.map((m, idx) => ({ ...m, index: idx })),
    };
    onConfirmScannedTab(doc);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Paso 1: Subida múltiple y configuración */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">
            <ScanLine size={17} />
            Importador y escáner de capturas (Songsterr / Songscription)
          </h2>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => void handleFilesSelected(e.target.files)}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} />
              Subir capturas (1, 2, 3...)
            </button>
            <button type="button" className="btn" onClick={handleLoadSample}>
              <Sparkles size={15} />
              Cargar captura de ejemplo (3/4)
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            gap: '0.6rem',
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: '0.75rem',
          }}
        >
          <input
            type="text"
            className="input"
            style={{ flex: '1 1 200px', maxWidth: 300 }}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título del arreglo"
            aria-label="Título de la tablatura escaneada"
          />

          <select
            className="select"
            value={`${timeSignature.beats}/${timeSignature.beatValue}`}
            onChange={(e) => {
              const [b, bv] = e.target.value.split('/').map(Number);
              setTimeSignature({ beats: b, beatValue: bv });
            }}
            aria-label="Compás de las capturas"
          >
            <option value="3/4">Compás 3/4</option>
            <option value="4/4">Compás 4/4</option>
            <option value="6/8">Compás 6/8</option>
          </select>

          <select
            className="select"
            value={tuningId}
            onChange={(e) => setTuningId(e.target.value)}
            aria-label="Afinación"
          >
            {TUNING_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <label className="slider-field">
            <span>BPM</span>
            <input
              type="number"
              className="input"
              style={{ width: 68 }}
              min={30}
              max={240}
              value={bpm}
              onChange={(e) => setBpm(Math.max(30, Math.min(240, Number(e.target.value) || 96)))}
            />
          </label>

          <button
            type="button"
            className="btn btn-primary"
            disabled={images.length === 0 || isScanning}
            onClick={() => void runScanAll()}
          >
            <ScanLine size={15} />
            {isScanning ? 'Analizando...' : `Extraer TAB (${images.length})`}
          </button>
        </div>

        {/* Cola de capturas con reordenamiento */}
        {images.length > 0 ? (
          <div className="scanner-queue">
            {images.map((item, idx) => (
              <div
                key={item.id}
                className={`queue-thumb ${activeImage?.id === item.id ? 'active' : ''}`}
                onClick={() => setActiveImageId(item.id)}
              >
                <img src={item.dataUrl} alt={item.name} />
                <div style={{ fontSize: '0.75rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  #{idx + 1} · {item.name}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.2rem' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={idx === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      moveImage(item.id, -1);
                    }}
                    title="Mover antes"
                  >
                    <ArrowLeft size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={idx === images.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      moveImage(item.id, 1);
                    }}
                    title="Mover después"
                  >
                    <ArrowRight size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeImage(item.id);
                    }}
                    title="Quitar captura"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Sube una o varias capturas de pantalla de tablaturas (6 cuerdas) o pulsa &ldquo;Cargar captura de ejemplo (3/4)&rdquo; para probar la extracción lado a lado.
          </p>
        )}
      </section>

      {/* Paso 2: Vista lado a lado — Imagen original + recorte vs. Corrección rápida */}
      {activeImage && (
        <div className="scanner-split">
          <section className="panel">
            <div className="panel-header">
              <h3 className="panel-title">Imagen original y recorte por sistema</h3>
              {activeScan && (
                <span className="badge badge-same">
                  {activeScan.detectedNotesCount} notas detectadas
                </span>
              )}
            </div>

            <div className="scanner-canvas-wrap">
              <canvas ref={previewCanvasRef} />
            </div>

            <div className="crop-sliders">
              <label>
                Recorte superior ({Math.round(activeImage.crop.top * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={0.85}
                  step={0.01}
                  value={activeImage.crop.top}
                  onChange={(e) => updateCrop('top', Number(e.target.value))}
                />
              </label>
              <label>
                Recorte inferior ({Math.round(activeImage.crop.bottom * 100)}%)
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.01}
                  value={activeImage.crop.bottom}
                  onChange={(e) => updateCrop('bottom', Number(e.target.value))}
                />
              </label>
              <label>
                Recorte izquierdo ({Math.round(activeImage.crop.left * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={0.85}
                  step={0.01}
                  value={activeImage.crop.left}
                  onChange={(e) => updateCrop('left', Number(e.target.value))}
                />
              </label>
              <label>
                Recorte derecho ({Math.round(activeImage.crop.right * 100)}%)
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.01}
                  value={activeImage.crop.right}
                  onChange={(e) => updateCrop('right', Number(e.target.value))}
                />
              </label>
            </div>

            {activeScan?.warnings.map((w, i) => (
              <p
                key={i}
                style={{
                  margin: '0.65rem 0 0',
                  fontSize: '0.8rem',
                  color: 'var(--accent-octave)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                }}
              >
                <AlertTriangle size={14} />
                {w}
              </p>
            ))}
          </section>

          <section className="panel">
            <div className="panel-header">
              <h3 className="panel-title">Corrección rápida antes de confirmar</h3>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                {uncertainTotal > 0 && (
                  <button
                    type="button"
                    className={`btn btn-sm ${onlyUncertain ? 'btn-danger' : ''}`}
                    onClick={() => setOnlyUncertain((v) => !v)}
                  >
                    {onlyUncertain ? 'Ver todas' : `Solo "?" (${uncertainTotal})`}
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={draftMeasures.length === 0}
                  onClick={handleConfirm}
                >
                  <CheckCircle2 size={15} />
                  Confirmar y guardar en IndexedDB
                </button>
              </div>
            </div>

            {draftMeasures.length === 0 ? (
              <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: 0 }}>
                Ajusta el recorte si hace falta y pulsa &ldquo;Extraer TAB&rdquo; para reconstruir los compases y revisar las notas aquí.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: 540, overflowY: 'auto' }}>
                {draftMeasures.map((measure, mIdx) => {
                  const visibleNotes = onlyUncertain
                    ? measure.notes.filter((n) => n.uncertain || n.fret === null)
                    : measure.notes;

                  return (
                    <div
                      key={measure.id}
                      style={{
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 9,
                        padding: '0.6rem',
                        background: 'var(--bg-app)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          marginBottom: '0.45rem',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <span className="badge">Compás {mIdx + 1}</span>
                          <input
                            type="text"
                            className="chord-input"
                            value={measure.chord ?? ''}
                            placeholder="Acorde"
                            onChange={(e) => updateDraftMeasureChord(measure.id, e.target.value)}
                          />
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => addDraftNote(measure.id)}
                        >
                          <Plus size={13} />
                          Nota
                        </button>
                      </div>

                      {visibleNotes.length === 0 ? (
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          Sin notas en este compás.
                        </span>
                      ) : (
                        <table className="quick-fix-table">
                          <thead>
                            <tr>
                              <th>Cuerda</th>
                              <th>Traste</th>
                              <th>Tiempo</th>
                              <th>Duración</th>
                              <th>Nota</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {visibleNotes.map((note) => {
                              const isUnc = note.uncertain || note.fret === null;
                              return (
                                <tr key={note.id} className={isUnc ? 'row-uncertain' : ''}>
                                  <td>
                                    <select
                                      className="select"
                                      style={{ minHeight: 28, padding: '0.1rem 0.3rem' }}
                                      value={note.string}
                                      onChange={(e) =>
                                        updateDraftNote(measure.id, note.id, {
                                          string: Number(e.target.value) as GuitarStringNumber,
                                        })
                                      }
                                    >
                                      {[1, 2, 3, 4, 5, 6].map((s) => (
                                        <option key={s} value={s}>
                                          C{s}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td>
                                    <input
                                      type="number"
                                      className="input"
                                      style={{ width: 58, minHeight: 28, padding: '0.1rem 0.35rem' }}
                                      min={0}
                                      max={24}
                                      placeholder="?"
                                      value={note.fret ?? ''}
                                      onChange={(e) => {
                                        const v = e.target.value.trim();
                                        updateDraftNote(measure.id, note.id, {
                                          fret:
                                            v === ''
                                              ? null
                                              : Math.max(0, Math.min(24, Number.parseInt(v, 10))),
                                        });
                                      }}
                                    />
                                  </td>
                                  <td>
                                    <input
                                      type="number"
                                      className="input"
                                      style={{ width: 58, minHeight: 28, padding: '0.1rem 0.35rem' }}
                                      min={0}
                                      max={timeSignature.beats - 0.25}
                                      step={0.5}
                                      value={note.beat}
                                      onChange={(e) =>
                                        updateDraftNote(measure.id, note.id, {
                                          beat: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                    />
                                  </td>
                                  <td>
                                    <select
                                      className="select"
                                      style={{ minHeight: 28, padding: '0.1rem 0.3rem' }}
                                      value={note.duration}
                                      onChange={(e) =>
                                        updateDraftNote(measure.id, note.id, {
                                          duration: Number(e.target.value),
                                        })
                                      }
                                    >
                                      <option value={0.5}>1/8</option>
                                      <option value={1}>1/4</option>
                                      <option value={1.5}>1/4.</option>
                                      <option value={2}>1/2</option>
                                      <option value={3}>3/4</option>
                                    </select>
                                  </td>
                                  <td>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-ghost"
                                      disabled={note.fret === null}
                                      onClick={() => {
                                        if (note.fret !== null) {
                                          audioEngine.playPosition(note.string, note.fret, activeTuning);
                                        }
                                      }}
                                      title="Escuchar nota"
                                    >
                                      {note.fret !== null ? `${note.noteName}${note.octave}` : '?'}
                                    </button>
                                  </td>
                                  <td>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-ghost"
                                      onClick={() => deleteDraftNote(measure.id, note.id)}
                                      title="Eliminar nota"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
