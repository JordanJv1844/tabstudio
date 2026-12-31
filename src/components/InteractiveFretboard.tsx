import { useEffect, useMemo, useState } from 'react';
import { Check, Volume2, Guitar } from 'lucide-react';
import type { GuitarStringNumber, NotePosition, TabNote } from '../types/tab';
import {
  findEquivalentPositions,
  getStringShortLabel,
  positionToNote,
} from '../engine/guitarTheory';
import { audioEngine } from '../engine/audioEngine';

interface InteractiveFretboardProps {
  tuning: string[];
  selectedNote: TabNote | null;
  selectedMeasureIndex: number | null;
  onSavePosition: (stringNumber: GuitarStringNumber, fret: number) => void;
}

const STRINGS: GuitarStringNumber[] = [1, 2, 3, 4, 5, 6];
const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15, 17]);

export function InteractiveFretboard({
  tuning,
  selectedNote,
  selectedMeasureIndex,
  onSavePosition,
}: InteractiveFretboardProps) {
  const [maxFret, setMaxFret] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 12 : 15,
  );
  const [candidate, setCandidate] = useState<NotePosition | null>(null);

  // Al cambiar la nota seleccionada en la tablatura, reiniciamos la posición candidata
  useEffect(() => {
    setCandidate(null);
  }, [selectedNote?.id, selectedNote?.string, selectedNote?.fret]);

  const effectiveMaxFret = Math.max(
    maxFret,
    selectedNote?.fret !== null && selectedNote?.fret !== undefined ? selectedNote.fret : 0,
  );

  const equivalents = useMemo(() => {
    if (!selectedNote || selectedNote.fret === null) return null;
    return findEquivalentPositions(
      selectedNote.string,
      selectedNote.fret,
      tuning,
      effectiveMaxFret,
    );
  }, [selectedNote, tuning, effectiveMaxFret]);

  const sameOctaveMap = useMemo(() => {
    const map = new Map<string, NotePosition>();
    equivalents?.sameOctave.forEach((p) => map.set(`${p.string}:${p.fret}`, p));
    return map;
  }, [equivalents]);

  const otherOctavesMap = useMemo(() => {
    const map = new Map<string, NotePosition>();
    equivalents?.otherOctaves.forEach((p) => map.set(`${p.string}:${p.fret}`, p));
    return map;
  }, [equivalents]);

  const frets = Array.from({ length: effectiveMaxFret + 1 }, (_, i) => i);
  const gridCols = `44px repeat(${frets.length}, minmax(44px, 1fr))`;

  const handleFretClick = (stringNum: GuitarStringNumber, fret: number) => {
    const pos = positionToNote(stringNum, fret, tuning);
    setCandidate(pos);
    audioEngine.playPosition(stringNum, fret, tuning, 1.3);
  };

  const canApplyCandidate =
    Boolean(selectedNote && candidate) &&
    (candidate!.string !== selectedNote!.string || candidate!.fret !== selectedNote!.fret);

  return (
    <section className="panel" aria-label="Diapasón interactivo">
      <div className="panel-header">
        <h2 className="panel-title">
          <Guitar size={17} />
          Diapasón interactivo y selector de posiciones
        </h2>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', gap: '0.25rem' }}>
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

          {selectedNote && candidate && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!canApplyCandidate}
              onClick={() => {
                onSavePosition(candidate.string, candidate.fret);
                setCandidate(null);
              }}
            >
              <Check size={15} />
              Guardar posición en tablatura (C{candidate.string}·T{candidate.fret})
            </button>
          )}
        </div>
      </div>

      {/* Leyenda y estado actual */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.55rem',
          flexWrap: 'wrap',
          marginBottom: '0.65rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <span className="badge badge-primary">Posición actual</span>
          <span className="badge badge-same">Misma octava (reemplazo directo)</span>
          <span className="badge badge-octave">Otras octavas (alternativa)</span>
        </div>

        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          {candidate ? (
            <span>
              Previsualizando:{' '}
              <strong>
                Cuerda {candidate.string} · Traste {candidate.fret} ({candidate.label},{' '}
                {candidate.frequency.toFixed(1)} Hz)
              </strong>
            </span>
          ) : equivalents && selectedMeasureIndex !== null ? (
            <span>
              Nota seleccionada (Compás {selectedMeasureIndex + 1}):{' '}
              <strong>
                Cuerda {equivalents.current.string} · Traste {equivalents.current.fret} (
                {equivalents.current.label})
              </strong>
            </span>
          ) : (
            <span>Selecciona una nota de la tablatura o toca cualquier traste para previsualizar.</span>
          )}
        </div>
      </div>

      {/* Mástil horizontal con scroll táctil suave */}
      <div className="fretboard-scroll">
        <div className="fretboard-board">
          {/* Números de traste */}
          <div className="fret-numbers-row" style={{ gridTemplateColumns: gridCols }}>
            <span>Cda</span>
            {frets.map((f) => (
              <span key={f}>{f === 0 ? '0 (Aire)' : f}</span>
            ))}
          </div>

          {/* 6 cuerdas */}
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
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                    textAlign: 'center',
                  }}
                >
                  {stringNum}·{getStringShortLabel(stringNum, tuning)}
                </div>

                {frets.map((fret) => {
                  const key = `${stringNum}:${fret}`;
                  const isCurrent =
                    equivalents?.current.string === stringNum &&
                    equivalents?.current.fret === fret;
                  const samePos = sameOctaveMap.get(key);
                  const otherPos = otherOctavesMap.get(key);
                  const isCandidate =
                    candidate?.string === stringNum && candidate?.fret === fret;

                  const markerType = isCurrent
                    ? 'current'
                    : samePos
                      ? 'same-octave'
                      : otherPos
                        ? 'other-octave'
                        : null;

                  const info =
                    isCurrent
                      ? equivalents!.current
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

          {/* Inlays de referencia en el diapasón */}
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

      {/* Listas detalladas de reemplazo directo y alternativas de octava */}
      {equivalents && (
        <div className="positions-lists">
          <div className="position-card-list">
            <h4>Misma octava ({equivalents.current.label}) — reemplazo directo</h4>
            {equivalents.sameOctave.length === 0 ? (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                No hay otra posición equivalente en el rango 0–{effectiveMaxFret}.
              </span>
            ) : (
              <div className="position-pills">
                {equivalents.sameOctave.map((pos) => {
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
                      Cuerda {pos.string} · Traste {pos.fret} ({pos.label})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="position-card-list">
            <h4>Otras octavas de {equivalents.current.noteName} — alternativas de arreglo</h4>
            {equivalents.otherOctaves.length === 0 ? (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Sin alternativas en el rango 0–{effectiveMaxFret}.
              </span>
            ) : (
              <div className="position-pills">
                {equivalents.otherOctaves.map((pos) => {
                  const isSel =
                    candidate?.string === pos.string && candidate?.fret === pos.fret;
                  return (
                    <button
                      key={`${pos.string}:${pos.fret}`}
                      type="button"
                      className={`position-pill ${isSel ? 'selected' : ''}`}
                      onClick={() => handleFretClick(pos.string, pos.fret)}
                    >
                      Cuerda {pos.string} · Traste {pos.fret} · {pos.label}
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
