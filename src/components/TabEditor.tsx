import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Volume2 } from 'lucide-react';
import type { GuitarStringNumber, TabDocument, TabNote } from '../types/tab';
import { getStringShortLabel, TUNING_PRESETS } from '../engine/guitarTheory';

export interface SelectedNoteRef {
  measureIndex: number;
  noteId: string;
}

export interface LoopSlotRange {
  startSlot: number;
  endSlot: number;
}

interface TabEditorProps {
  tab: TabDocument;
  selectedNoteRef: SelectedNoteRef | null;
  playingSlot: number | null;
  loopEnabled: boolean;
  loopRange: LoopSlotRange;
  onLoopRangeChange: (range: LoopSlotRange) => void;
  onSelectNote: (measureIndex: number, note: TabNote) => void;
  onCellClick: (measureIndex: number, stringNumber: GuitarStringNumber, beat: number) => void;
  onUpdateNoteFret: (measureIndex: number, noteId: string, fret: number | null) => void;
  onDeleteNote: (measureIndex: number, noteId: string) => void;
  onUpdateMeasureChord: (measureIndex: number, chord: string) => void;
  onUpdateMetadata: (patch: Partial<TabDocument['metadata']>) => void;
  onAddMeasure: () => void;
  onPreviewNote: (note: TabNote) => void;
}

const STRINGS: GuitarStringNumber[] = [1, 2, 3, 4, 5, 6];

function computeMeasuresPerRow(width: number): number {
  if (width >= 1120) return 4;
  if (width >= 720) return 3;
  return 2;
}

export function TabEditor({
  tab,
  selectedNoteRef,
  playingSlot,
  loopEnabled,
  loopRange,
  onLoopRangeChange,
  onSelectNote,
  onCellClick,
  onUpdateNoteFret,
  onDeleteNote,
  onUpdateMeasureChord,
  onUpdateMetadata,
  onAddMeasure,
  onPreviewNote,
}: TabEditorProps) {
  const [inlineEditKey, setInlineEditKey] = useState<string | null>(null);
  const [inlineValue, setInlineValue] = useState('');
  const [measuresPerRow, setMeasuresPerRow] = useState<number>(() =>
    typeof window !== 'undefined' ? computeMeasuresPerRow(window.innerWidth) : 4,
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStartSlotRef = useRef<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? window.innerWidth;
      setMeasuresPerRow(computeMeasuresPerRow(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const beatsPerMeasure = tab.metadata.timeSignature.beats;
  const slotsPerMeasure = Math.max(4, beatsPerMeasure * 2);

  const selectedMeasure =
    selectedNoteRef !== null ? tab.measures[selectedNoteRef.measureIndex] : undefined;
  const selectedNote = selectedMeasure?.notes.find((n) => n.id === selectedNoteRef?.noteId);

  const currentTuningKey = tab.metadata.tuning.join(',');
  const activePreset = TUNING_PRESETS.find((p) => p.notes.join(',') === currentTuningKey);

  // Agrupar compases en sistemas/filas horizontales que crecen hacia abajo (como una tablatura real)
  const systems: number[][] = [];
  for (let i = 0; i < tab.measures.length; i += measuresPerRow) {
    const rowIndices: number[] = [];
    for (let j = i; j < Math.min(tab.measures.length, i + measuresPerRow); j++) {
      rowIndices.push(j);
    }
    systems.push(rowIndices);
  }

  const handleRulerPointerDown = (slotIdx: number) => {
    dragStartSlotRef.current = slotIdx;
    onLoopRangeChange({ startSlot: slotIdx, endSlot: slotIdx });
  };

  const handleRulerPointerEnter = (slotIdx: number) => {
    if (dragStartSlotRef.current === null) return;
    const anchor = dragStartSlotRef.current;
    onLoopRangeChange({
      startSlot: Math.min(anchor, slotIdx),
      endSlot: Math.max(anchor, slotIdx),
    });
  };

  const handleRulerPointerUp = () => {
    dragStartSlotRef.current = null;
  };

  const commitInlineEdit = (measureIndex: number, noteId: string) => {
    const trimmed = inlineValue.trim();
    if (trimmed === '') {
      onUpdateNoteFret(measureIndex, noteId, null);
    } else {
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 24) {
        onUpdateNoteFret(measureIndex, noteId, parsed);
      }
    }
    setInlineEditKey(null);
  };

  return (
    <section
      ref={containerRef}
      className="panel"
      aria-label="Tablatura"
      onPointerUp={handleRulerPointerUp}
      onPointerLeave={handleRulerPointerUp}
    >
      {/* Cabecera minimalista del documento */}
      <div className="panel-header" style={{ marginBottom: '0.65rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', flex: 1 }}>
          <input
            type="text"
            className="input tab-title-input"
            value={tab.metadata.title}
            onChange={(e) => onUpdateMetadata({ title: e.target.value })}
            aria-label="Título de la tablatura"
          />

          <select
            className="select select-compact"
            value={`${tab.metadata.timeSignature.beats}/${tab.metadata.timeSignature.beatValue}`}
            onChange={(e) => {
              const [b, bv] = e.target.value.split('/').map(Number);
              onUpdateMetadata({ timeSignature: { beats: b, beatValue: bv } });
            }}
            aria-label="Compás"
          >
            <option value="3/4">3/4</option>
            <option value="4/4">4/4</option>
            <option value="6/8">6/8</option>
            <option value="2/4">2/4</option>
          </select>

          <select
            className="select select-compact"
            value={activePreset?.id ?? 'standard'}
            onChange={(e) => {
              const preset = TUNING_PRESETS.find((p) => p.id === e.target.value);
              if (preset) onUpdateMetadata({ tuning: [...preset.notes] });
            }}
            aria-label="Afinación"
          >
            {TUNING_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {selectedNote && selectedNoteRef ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <span className="badge badge-primary">
              C{selectedNote.string} · Traste {selectedNote.fret ?? '?'} (
              {selectedNote.fret !== null ? `${selectedNote.noteName}${selectedNote.octave}` : '?'})
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={selectedNote.fret === null}
              onClick={() => onPreviewNote(selectedNote)}
              title="Escuchar nota"
            >
              <Volume2 size={13} />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => onDeleteNote(selectedNoteRef.measureIndex, selectedNote.id)}
              title="Borrar nota (Supr)"
            >
              <Trash2 size={13} />
            </button>
          </div>
        ) : (
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Arrastra en la fila superior para marcar Loop A–B · Clic en un número para sonar o editar (0–9)
          </span>
        )}
      </div>

      {/* Sistemas apilados verticalmente (crecen hacia abajo, sin scroll horizontal) */}
      <div className="tab-sheet-systems">
        {systems.map((rowMeasureIndices, sysIdx) => {
          const rowSlots = rowMeasureIndices.flatMap((measureIndex) =>
            Array.from({ length: slotsPerMeasure }, (_, stepInMeasure) => ({
              globalSlot: measureIndex * slotsPerMeasure + stepInMeasure,
              measureIndex,
              stepInMeasure,
              beat: stepInMeasure * 0.5,
              isMeasureStart: stepInMeasure === 0,
              isMeasureEnd: stepInMeasure === slotsPerMeasure - 1,
            })),
          );

          // Mantenemos ancho de columna proporcional al máximo de compases por fila para que la última fila no se estire de forma extraña
          const paddedCols = measuresPerRow * slotsPerMeasure;
          const emptyPadCount = Math.max(0, paddedCols - rowSlots.length);

          return (
            <div key={`sys-${sysIdx}`} className="tab-system-row">
              <div
                className="tab-system-grid"
                style={{
                  gridTemplateColumns: `32px repeat(${paddedCols}, minmax(0, 1fr))`,
                }}
              >
                {/* Fila superior del sistema: número de compás inicial + acordes + selección Loop A-B */}
                <div
                  className="ctab-sys-corner"
                  title={`Sistema desde el compás ${rowMeasureIndices[0] + 1}`}
                >
                  {rowMeasureIndices[0] + 1}
                </div>

                {rowSlots.map((slot) => {
                  const inLoop =
                    slot.globalSlot >= loopRange.startSlot &&
                    slot.globalSlot <= loopRange.endSlot;
                  const isStart = slot.globalSlot === loopRange.startSlot;
                  const isEnd = slot.globalSlot === loopRange.endSlot;
                  const measure = tab.measures[slot.measureIndex];

                  return (
                    <div
                      key={`ruler-${slot.globalSlot}`}
                      className={`ctab-ruler-cell ${inLoop ? 'in-loop' : ''} ${
                        slot.isMeasureEnd ? 'bar-right' : ''
                      }`}
                      onPointerDown={() => handleRulerPointerDown(slot.globalSlot)}
                      onPointerEnter={() => handleRulerPointerEnter(slot.globalSlot)}
                      title="Arrastra para marcar inicio y fin del bucle A-B"
                    >
                      {isStart && <span className="loop-pin">A</span>}
                      {isEnd && !isStart && <span className="loop-pin">B</span>}
                      {slot.isMeasureStart && (
                        <input
                          type="text"
                          className="ctab-chord-inline"
                          value={measure?.chord ?? ''}
                          placeholder=""
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateMeasureChord(slot.measureIndex, e.target.value)
                          }
                          aria-label={`Acorde compás ${slot.measureIndex + 1}`}
                        />
                      )}
                    </div>
                  );
                })}

                {emptyPadCount > 0 && (
                  <div
                    className="ctab-pad-cell"
                    style={{ gridColumn: `span ${emptyPadCount}` }}
                  />
                )}

                {/* 6 cuerdas continuas de este sistema */}
                {STRINGS.map((stringNum) => (
                  <div key={`sys-${sysIdx}-s-${stringNum}`} style={{ display: 'contents' }}>
                    <div className="ctab-string-label">
                      {getStringShortLabel(stringNum, tab.metadata.tuning)}
                    </div>

                    {rowSlots.map((slot) => {
                      const measure = tab.measures[slot.measureIndex];
                      const note = measure?.notes.find(
                        (n) =>
                          n.string === stringNum && Math.abs(n.beat - slot.beat) < 0.15,
                      );
                      const isSelected =
                        selectedNoteRef?.measureIndex === slot.measureIndex &&
                        selectedNoteRef?.noteId === note?.id;
                      const isPlayingCol = playingSlot === slot.globalSlot;
                      const inLoop =
                        loopEnabled &&
                        slot.globalSlot >= loopRange.startSlot &&
                        slot.globalSlot <= loopRange.endSlot;
                      const editKey = note ? `${slot.measureIndex}:${note.id}` : null;
                      const isEditingInline = editKey !== null && inlineEditKey === editKey;

                      return (
                        <div
                          key={`cell-${stringNum}-${slot.globalSlot}`}
                          className={`ctab-cell ${slot.isMeasureEnd ? 'bar-right' : ''} ${
                            inLoop ? 'in-loop' : ''
                          } ${isPlayingCol ? 'is-playing' : ''}`}
                          onClick={() => {
                            if (note) {
                              onSelectNote(slot.measureIndex, note);
                            } else {
                              onCellClick(slot.measureIndex, stringNum, slot.beat);
                            }
                          }}
                          onDoubleClick={(e) => {
                            if (!note || !editKey) return;
                            e.stopPropagation();
                            setInlineEditKey(editKey);
                            setInlineValue(note.fret !== null ? String(note.fret) : '');
                          }}
                        >
                          {note &&
                            (isEditingInline ? (
                              <input
                                type="text"
                                inputMode="numeric"
                                className="ctab-inline-input"
                                autoFocus
                                value={inlineValue}
                                onChange={(e) =>
                                  setInlineValue(
                                    e.target.value.replace(/[^0-9]/g, '').slice(0, 2),
                                  )
                                }
                                onBlur={() => commitInlineEdit(slot.measureIndex, note.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter')
                                    commitInlineEdit(slot.measureIndex, note.id);
                                  if (e.key === 'Escape') setInlineEditKey(null);
                                }}
                                onClick={(e) => e.stopPropagation()}
                              />
                            ) : (
                              <span
                                className={`tab-note-chip ${isSelected ? 'selected' : ''} ${
                                  note.uncertain || note.fret === null ? 'uncertain' : ''
                                }`}
                                title={
                                  note.fret !== null
                                    ? `Cuerda ${stringNum} · Traste ${note.fret} (${note.noteName}${note.octave})`
                                    : 'Nota incierta (?) — clic y escribe el traste (0–9)'
                                }
                              >
                                {note.fret !== null ? note.fret : '?'}
                              </span>
                            ))}
                        </div>
                      );
                    })}

                    {emptyPadCount > 0 && (
                      <div
                        className="ctab-pad-string"
                        style={{ gridColumn: `span ${emptyPadCount}` }}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.2rem' }}>
          <button type="button" className="btn btn-sm" onClick={onAddMeasure}>
            <Plus size={14} />
            Añadir compás
          </button>
        </div>
      </div>
    </section>
  );
}
