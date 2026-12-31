import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { GuitarStringNumber, TabDocument, TabNote } from '../types/tab';
import { getStringShortLabel } from '../engine/guitarTheory';
import { MULTI_NOTE_PALETTE } from './InteractiveFretboard';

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
  editMode: boolean;
  selectedNoteRefs: SelectedNoteRef[];
  cursorSlot: number;
  playingSlot: number | null;
  loopEnabled: boolean;
  loopRange: LoopSlotRange;
  onCursorSlotChange: (slot: number) => void;
  onLoopRangeChange: (range: LoopSlotRange) => void;
  onSelectSingleNote: (measureIndex: number, note: TabNote, globalSlot: number) => void;
  onToggleMultiNote: (measureIndex: number, note: TabNote, globalSlot: number) => void;
  onClearSelection: () => void;
  onCellInsert: (measureIndex: number, stringNumber: GuitarStringNumber, beat: number, globalSlot: number) => void;
  onUpdateNoteFret: (measureIndex: number, noteId: string, fret: number | null) => void;
  onDeleteNote: (measureIndex: number, noteId: string) => void;
  onUpdateMeasureChord: (measureIndex: number, chord: string) => void;
  onUpdateMetadata: (patch: Partial<TabDocument['metadata']>) => void;
  onAddMeasure: () => void;
}

const STRINGS: GuitarStringNumber[] = [1, 2, 3, 4, 5, 6];
const LONG_PRESS_MS = 380;

function computeMeasuresPerRow(width: number): number {
  if (width >= 1120) return 4;
  if (width >= 720) return 3;
  return 2;
}

export function TabEditor({
  tab,
  editMode,
  selectedNoteRefs,
  cursorSlot,
  playingSlot,
  loopEnabled,
  loopRange,
  onCursorSlotChange,
  onLoopRangeChange,
  onSelectSingleNote,
  onToggleMultiNote,
  onClearSelection,
  onCellInsert,
  onUpdateNoteFret,
  onDeleteNote,
  onUpdateMeasureChord,
  onUpdateMetadata,
  onAddMeasure,
}: TabEditorProps) {
  const [inlineEditKey, setInlineEditKey] = useState<string | null>(null);
  const [inlineValue, setInlineValue] = useState('');
  const [measuresPerRow, setMeasuresPerRow] = useState<number>(() =>
    typeof window !== 'undefined' ? computeMeasuresPerRow(window.innerWidth) : 4,
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStartSlotRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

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
  const isMultiSelectActive = !editMode && selectedNoteRefs.length > 1;
  const primaryRef = selectedNoteRefs.length === 1 ? selectedNoteRefs[0] : null;
  const primaryNote =
    primaryRef !== null
      ? tab.measures[primaryRef.measureIndex]?.notes.find((n) => n.id === primaryRef.noteId) ?? null
      : null;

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

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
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
      className="panel tab-sheet-panel"
      aria-label="Tablatura"
      onPointerUp={handleRulerPointerUp}
      onPointerLeave={handleRulerPointerUp}
    >
      {/* Cabecera contextual ultralimpia: solo aparece cuando aporta valor */}
      {(editMode || isMultiSelectActive) && (
        <div className="tab-context-bar">
          {editMode ? (
            <>
              <input
                type="text"
                className="input tab-title-input"
                value={tab.metadata.title}
                onChange={(e) => onUpdateMetadata({ title: e.target.value })}
                aria-label="Título de la tablatura"
              />
              {primaryNote && primaryRef && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span className="badge badge-primary">
                    C{primaryNote.string}·T{primaryNote.fret ?? '?'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-icon btn-sm btn-danger"
                    onClick={() => onDeleteNote(primaryRef.measureIndex, primaryNote.id)}
                    title="Borrar nota (Supr)"
                    aria-label="Borrar nota"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', width: '100%', justifyContent: 'space-between' }}>
              <span className="badge badge-primary">
                {selectedNoteRefs.length} notas seleccionadas (toca más notas para comparar en el diapasón)
              </span>
              <button
                type="button"
                className="btn btn-icon btn-sm"
                onClick={onClearSelection}
                title="Limpiar selección"
                aria-label="Limpiar selección"
              >
                <X size={14} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Sistemas verticales de 6 cuerdas */}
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

          const paddedCols = measuresPerRow * slotsPerMeasure;
          const emptyPadCount = Math.max(0, paddedCols - rowSlots.length);

          return (
            <div key={`sys-${sysIdx}`} className="tab-system-row">
              <div
                className="tab-system-grid"
                style={{
                  gridTemplateColumns: `30px repeat(${paddedCols}, minmax(0, 1fr))`,
                }}
              >
                {/* Fila superior del sistema: compás inicial + acordes + selección Loop A-B */}
                <div className="ctab-sys-corner">{rowMeasureIndices[0] + 1}</div>

                {rowSlots.map((slot) => {
                  const inLoop =
                    loopEnabled &&
                    slot.globalSlot >= loopRange.startSlot &&
                    slot.globalSlot <= loopRange.endSlot;
                  const isStart = loopEnabled && slot.globalSlot === loopRange.startSlot;
                  const isEnd = loopEnabled && slot.globalSlot === loopRange.endSlot;
                  const measure = tab.measures[slot.measureIndex];

                  return (
                    <div
                      key={`ruler-${slot.globalSlot}`}
                      className={`ctab-ruler-cell ${inLoop ? 'in-loop' : ''} ${
                        slot.isMeasureEnd ? 'bar-right' : ''
                      }`}
                      onPointerDown={() => handleRulerPointerDown(slot.globalSlot)}
                      onPointerEnter={() => handleRulerPointerEnter(slot.globalSlot)}
                      title="Arrastra para marcar tramo de bucle A-B"
                    >
                      {isStart && <span className="loop-pin">A</span>}
                      {isEnd && !isStart && <span className="loop-pin">B</span>}
                      {slot.isMeasureStart &&
                        (editMode ? (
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
                        ) : (
                          measure?.chord && (
                            <span className="ctab-chord-text">{measure.chord}</span>
                          )
                        ))}
                    </div>
                  );
                })}

                {emptyPadCount > 0 && (
                  <div
                    className="ctab-pad-cell"
                    style={{ gridColumn: `span ${emptyPadCount}` }}
                  />
                )}

                {/* 6 cuerdas continuas */}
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

                      const selIndex = note
                        ? selectedNoteRefs.findIndex(
                            (r) =>
                              r.measureIndex === slot.measureIndex && r.noteId === note.id,
                          )
                        : -1;
                      const isSelected = selIndex >= 0;
                      const multiColor =
                        isMultiSelectActive && isSelected
                          ? MULTI_NOTE_PALETTE[selIndex % MULTI_NOTE_PALETTE.length]
                          : null;

                      const isPlayingCol = playingSlot === slot.globalSlot;
                      const isCursorCol = playingSlot === null && cursorSlot === slot.globalSlot;
                      const inLoop =
                        loopEnabled &&
                        slot.globalSlot >= loopRange.startSlot &&
                        slot.globalSlot <= loopRange.endSlot;

                      const editKey = note ? `${slot.measureIndex}:${note.id}` : null;
                      const isEditingInline =
                        editMode && editKey !== null && inlineEditKey === editKey;

                      return (
                        <div
                          key={`cell-${stringNum}-${slot.globalSlot}`}
                          className={`ctab-cell ${slot.isMeasureEnd ? 'bar-right' : ''} ${
                            inLoop ? 'in-loop' : ''
                          } ${isPlayingCol ? 'is-playing' : ''} ${
                            isCursorCol ? 'is-cursor' : ''
                          } ${editMode ? 'mode-edit' : 'mode-view'}`}
                          onPointerDown={() => {
                            longPressTriggeredRef.current = false;
                            if (!editMode && note) {
                              clearLongPress();
                              longPressTimerRef.current = window.setTimeout(() => {
                                longPressTriggeredRef.current = true;
                                onToggleMultiNote(slot.measureIndex, note, slot.globalSlot);
                              }, LONG_PRESS_MS);
                            }
                          }}
                          onPointerUp={clearLongPress}
                          onPointerLeave={clearLongPress}
                          onPointerCancel={clearLongPress}
                          onClick={(e) => {
                            if (longPressTriggeredRef.current) {
                              longPressTriggeredRef.current = false;
                              return;
                            }
                            if (note) {
                              if (!editMode && (e.ctrlKey || e.metaKey || isMultiSelectActive)) {
                                onToggleMultiNote(slot.measureIndex, note, slot.globalSlot);
                              } else {
                                onSelectSingleNote(slot.measureIndex, note, slot.globalSlot);
                              }
                            } else if (editMode) {
                              onCellInsert(slot.measureIndex, stringNum, slot.beat, slot.globalSlot);
                            } else {
                              // Modo Ver: clic en espacio vacío coloca la barra de inicio de reproducción
                              onCursorSlotChange(slot.globalSlot);
                            }
                          }}
                          onDoubleClick={(e) => {
                            if (!editMode || !note || !editKey) return;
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
                                className={`tab-note-chip ${
                                  isSelected && !multiColor ? 'selected' : ''
                                } ${note.uncertain || note.fret === null ? 'uncertain' : ''}`}
                                style={
                                  multiColor
                                    ? {
                                        background: multiColor.dark,
                                        borderColor: multiColor.light,
                                        color: multiColor.darkText,
                                      }
                                    : undefined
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

        {editMode && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
            <button type="button" className="btn btn-sm" onClick={onAddMeasure}>
              <Plus size={14} />
              Añadir compás
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
