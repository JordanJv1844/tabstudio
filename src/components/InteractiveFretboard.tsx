import { useEffect, useMemo, useState } from 'react';
import { Check, Volume2, Guitar, X } from 'lucide-react';
import type { GuitarStringNumber, NotePosition, TabNote } from '../types/tab';
import {
  findEquivalentPositions,
  getStringShortLabel,
  positionToNote,
} from '../engine/guitarTheory';
import { audioEngine } from '../engine/audioEngine';

export interface MultiNotePaletteEntry {
  /** Tono oscuro para la posición original en la tablatura */
  dark: string;
  /** Tono más claro para variaciones / otras octavas de la misma nota */
  light: string;
  /** Texto legible sobre dark */
  darkText: string;
  /** Texto legible sobre light */
  lightText: string;
}

export const MULTI_NOTE_PALETTE: MultiNotePaletteEntry[] = [
  { dark: '#275278', light: '#76a9d4', darkText: '#f8fafc', lightText: '#0f141c' },
  { dark: '#2e6349', light: '#81b89b', darkText: '#f8fafc', lightText: '#0f141c' },
  { dark: '#855a1c', light: '#d6ab6e', darkText: '#f8fafc', lightText: '#0f141c' },
  { dark: '#54437a', light: '#a392cc', darkText: '#f8fafc', lightText: '#0f141c' },
  { dark: '#873a3a', light: '#d18282', darkText: '#f8fafc', lightText: '#0f141c' },
  { dark: '#266169', light: '#73b7bf', darkText: '#f8fafc', lightText: '#0f141c' },
];

export interface SelectedNoteItem {
  measureIndex: number;
  note: TabNote;
}

interface InteractiveFretboardProps {
  tuning: string[];
  selectedNotes: SelectedNoteItem[];
  onSavePosition: (stringNumber: GuitarStringNumber, fret: number) => void;
  onClearSelection?: () => void;
}

const STRINGS: GuitarStringNumber[] = [1, 2, 3, 4, 5, 6];
const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15, 17]);

export function InteractiveFretboard({
  tuning,
  selectedNotes,
  onSavePosition,
  onClearSelection,
}: InteractiveFretboardProps) {
  const [maxFret, setMaxFret] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 12 : 15,
  );
  const [candidate, setCandidate] = useState<NotePosition | null>(null);

  const validSelected = useMemo(
    () => selectedNotes.filter((item) => item.note.fret !== null),
    [selectedNotes],
  );
  const isMultiMode = validSelected.length > 1;
  const singleItem = validSelected.length === 1 ? validSelected[0] : null;
  const singleNote = singleItem?.note ?? null;

  useEffect(() => {
    setCandidate(null);
  }, [singleNote?.id, singleNote?.string, singleNote?.fret, isMultiMode]);

  const maxSelectedFret = validSelected.reduce(
    (acc, it) => Math.max(acc, it.note.fret ?? 0),
    0,
  );
  const effectiveMaxFret = Math.max(maxFret, maxSelectedFret);

  // Modo 1 sola nota: posición actual, misma octava y otras octavas
  const singleEquivalents = useMemo(() => {
    if (!singleNote || singleNote.fret === null) return null;
    return findEquivalentPositions(
      singleNote.string,
      singleNote.fret,
      tuning,
      effectiveMaxFret,
    );
  }, [singleNote, tuning, effectiveMaxFret]);

  const sameOctaveMap = useMemo(() => {
    const map = new Map<string, NotePosition>();
    singleEquivalents?.sameOctave.forEach((p) => map.set(`${p.string}:${p.fret}`, p));
    return map;
  }, [singleEquivalents]);

  const otherOctavesMap = useMemo(() => {
    const map = new Map<string, NotePosition>();
    singleEquivalents?.otherOctaves.forEach((p) => map.set(`${p.string}:${p.fret}`, p));
    return map;
  }, [singleEquivalents]);

  // Modo multi-nota: cada nota tiene su color propio (tono oscuro = original, tono claro = variaciones)
  const multiCellMap = useMemo(() => {
    const map = new Map<
      string,
      { palette: MultiNotePaletteEntry; isOriginal: boolean; label: string }
    >();
    if (!isMultiMode) return map;

    validSelected.forEach((item, idx) => {
      if (item.note.fret === null) return;
      const palette = MULTI_NOTE_PALETTE[idx % MULTI_NOTE_PALETTE.length];
      const eq = findEquivalentPositions(
        item.note.string,
        item.note.fret,
        tuning,
        effectiveMaxFret,
      );

      // Primero colocamos variaciones (tono claro) si no hay ya una posición original ocupando ese traste
      for (const pos of [...eq.sameOctave, ...eq.otherOctaves]) {
        const key = `${pos.string}:${pos.fret}`;
        const existing = map.get(key);
        if (!existing) {
          map.set(key, { palette, isOriginal: false, label: pos.label });
        }
      }
      // Luego la posición original (tono oscuro) siempre tiene prioridad visual
      const origKey = `${eq.current.string}:${eq.current.fret}`;
      map.set(origKey, { palette, isOriginal: true, label: eq.current.label });
    });

    return map;
  }, [isMultiMode, validSelected, tuning, effectiveMaxFret]);

  const frets = Array.from({ length: effectiveMaxFret + 1 }, (_, i) => i);
  const gridCols = `40px repeat(${frets.length}, minmax(42px, 1fr))`;

  const handleFretClick = (stringNum: GuitarStringNumber, fret: number) => {
    const pos = positionToNote(stringNum, fret, tuning);
    setCandidate(pos);
    audioEngine.playPosition(stringNum, fret, tuning, 1.3);
  };

  const canApplyCandidate =
    !isMultiMode &&
    Boolean(singleNote && candidate) &&
    (candidate!.string !== singleNote!.string || candidate!.fret !== singleNote!.fret);

  return (
    <section className="panel fretboard-panel" aria-label="Diapasón interactivo">
      <div className="panel-header" style={{ marginBottom: '0.55rem' }}>
        <h2 className="panel-title">
          <Guitar size={16} />
          Diapasón
        </h2>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', gap: '0.2rem' }}>
            {[12, 15, 18].map((range) => (
              <button
                key={range}
                type="button"
                className={`btn btn-sm ${maxFret === range ? 'btn-primary' : ''}`}
                onClick={() => setMaxFret(range)}
              >
                0–{range}
              </button>
            ))}
          </div>

          {!isMultiMode && singleNote && candidate && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!canApplyCandidate}
              onClick={() => {
                onSavePosition(candidate.string, candidate.fret);
                setCandidate(null);
              }}
            >
              <Check size={14} />
              Guardar (C{candidate.string}·T{candidate.fret})
            </button>
          )}
        </div>
      </div>

      {/* Leyenda adaptada según 1 nota vs varias notas */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.45rem',
          flexWrap: 'wrap',
          marginBottom: '0.55rem',
        }}
      >
        {isMultiMode ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            {validSelected.map((item, idx) => {
              const pal = MULTI_NOTE_PALETTE[idx % MULTI_NOTE_PALETTE.length];
              return (
                <span
                  key={`${item.measureIndex}:${item.note.id}`}
                  className="badge"
                  style={{
                    background: pal.dark,
                    borderColor: pal.light,
                    color: pal.darkText,
                  }}
                >
                  {item.note.noteName}
                  {item.note.octave} (C{item.note.string}·T{item.note.fret})
                </span>
              );
            })}
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              Oscuro = original · Claro = variaciones
            </span>
            {onClearSelection && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onClearSelection}
                title="Limpiar selección múltiple"
              >
                <X size={13} />
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            <span className="badge badge-primary">Actual</span>
            <span className="badge badge-same">Misma octava</span>
            <span className="badge badge-octave">Otras octavas</span>
          </div>
        )}

        {candidate && (
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            C{candidate.string} · T{candidate.fret} ({candidate.label})
          </span>
        )}
      </div>

      {/* Mástil horizontal */}
      <div className="fretboard-scroll">
        <div className="fretboard-board">
          <div className="fret-numbers-row" style={{ gridTemplateColumns: gridCols }}>
            <span />
            {frets.map((f) => (
              <span key={f}>{f === 0 ? '0' : f}</span>
            ))}
          </div>

          {STRINGS.map((stringNum) => {
            const thickness = 1.1 + (stringNum - 1) * 0.42;
            return (
              <div
                key={stringNum}
                className="fret-string-row"
                style={{ gridTemplateColumns: gridCols }}
              >
                <div
                  style={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                    textAlign: 'center',
                  }}
                >
                  {getStringShortLabel(stringNum, tuning)}
                </div>

                {frets.map((fret) => {
                  const key = `${stringNum}:${fret}`;
                  const isCandidate =
                    candidate?.string === stringNum && candidate?.fret === fret;

                  if (isMultiMode) {
                    const multiHit = multiCellMap.get(key);
                    return (
                      <button
                        key={fret}
                        type="button"
                        className={`fret-cell ${fret === 0 ? 'nut-cell' : ''}`}
                        style={{ ['--string-thickness' as string]: `${thickness}px` }}
                        onClick={() => handleFretClick(stringNum, fret)}
                        title={`Cuerda ${stringNum}, traste ${fret} (${positionToNote(stringNum, fret, tuning).label})`}
                      >
                        {multiHit ? (
                          <span
                            className={`fret-marker ${multiHit.isOriginal ? 'multi-original' : 'multi-variant'} ${
                              isCandidate ? 'candidate' : ''
                            }`}
                            style={{
                              background: multiHit.isOriginal
                                ? multiHit.palette.dark
                                : multiHit.palette.light,
                              color: multiHit.isOriginal
                                ? multiHit.palette.darkText
                                : multiHit.palette.lightText,
                              border: multiHit.isOriginal
                                ? `2px solid ${multiHit.palette.light}`
                                : '1px solid transparent',
                            }}
                          >
                            {multiHit.label}
                          </span>
                        ) : isCandidate ? (
                          <span className="fret-marker current candidate">
                            {candidate!.label}
                          </span>
                        ) : (
                          <span className="fret-ghost-dot">{fret}</span>
                        )}
                      </button>
                    );
                  }

                  const isCurrent =
                    singleEquivalents?.current.string === stringNum &&
                    singleEquivalents?.current.fret === fret;
                  const samePos = sameOctaveMap.get(key);
                  const otherPos = otherOctavesMap.get(key);

                  const markerType = isCurrent
                    ? 'current'
                    : samePos
                      ? 'same-octave'
                      : otherPos
                        ? 'other-octave'
                        : null;

                  const info =
                    isCurrent
                      ? singleEquivalents!.current
                      : samePos ?? otherPos ?? (isCandidate ? candidate : null);

                  return (
                    <button
                      key={fret}
                      type="button"
                      className={`fret-cell ${fret === 0 ? 'nut-cell' : ''}`}
                      style={{ ['--string-thickness' as string]: `${thickness}px` }}
                      onClick={() => handleFretClick(stringNum, fret)}
                      title={`Cuerda ${stringNum}, traste ${fret} (${positionToNote(stringNum, fret, tuning).label})`}
                    >
                      {markerType || isCandidate ? (
                        <span
                          className={`fret-marker ${markerType ?? 'current'} ${
                            isCandidate ? 'candidate' : ''
                          }`}
                        >
                          {info ? info.label : fret}
                        </span>
                      ) : (
                        <span className="fret-ghost-dot">{fret}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}

          <div className="fret-inlay-row" style={{ gridTemplateColumns: gridCols }}>
            <span />
            {frets.map((f) => (
              <div key={f}>
                {INLAY_FRETS.has(f) &&
                  (f === 12 ? (
                    <div className="inlay-double">
                      <span className="inlay-dot" />
                      <span className="inlay-dot" />
                    </div>
                  ) : (
                    <span className="inlay-dot" />
                  ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Listas detalladas solo cuando hay 1 nota seleccionada */}
      {!isMultiMode && singleEquivalents && (
        <div className="positions-lists">
          <div className="position-card-list">
            <h4>Misma octava ({singleEquivalents.current.label})</h4>
            {singleEquivalents.sameOctave.length === 0 ? (
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                Sin reemplazos en 0–{effectiveMaxFret}.
              </span>
            ) : (
              <div className="position-pills">
                {singleEquivalents.sameOctave.map((pos) => {
                  const isSel =
                    candidate?.string === pos.string && candidate?.fret === pos.fret;
                  return (
                    <button
                      key={`${pos.string}:${pos.fret}`}
                      type="button"
                      className={`position-pill ${isSel ? 'selected' : ''}`}
                      onClick={() => handleFretClick(pos.string, pos.fret)}
                    >
                      <Volume2 size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                      C{pos.string}·T{pos.fret} ({pos.label})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="position-card-list">
            <h4>Otras octavas de {singleEquivalents.current.noteName}</h4>
            {singleEquivalents.otherOctaves.length === 0 ? (
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                Sin alternativas en 0–{effectiveMaxFret}.
              </span>
            ) : (
              <div className="position-pills">
                {singleEquivalents.otherOctaves.map((pos) => {
                  const isSel =
                    candidate?.string === pos.string && candidate?.fret === pos.fret;
                  return (
                    <button
                      key={`${pos.string}:${pos.fret}`}
                      type="button"
                      className={`position-pill ${isSel ? 'selected' : ''}`}
                      onClick={() => handleFretClick(pos.string, pos.fret)}
                    >
                      C{pos.string}·T{pos.fret} · {pos.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
