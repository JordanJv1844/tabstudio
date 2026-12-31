import { Copy, Trash2, Volume2, PlusCircle } from 'lucide-react';
import type { GuitarStringNumber, TabDocument, TabNote } from '../types/tab';
import {
  formatDurationLabel,
  getStringShortLabel,
  TUNING_PRESETS,
} from '../engine/guitarTheory';

export interface SelectedNoteRef {
  measureIndex: number;
  noteId: string;
}

interface TabEditorProps {
  tab: TabDocument;
  selectedNoteRef: SelectedNoteRef | null;
  playingPosition: { measureIndex: number; beat: number } | null;
  loopEnabled: boolean;
  loopStartMeasure: number;
  loopEndMeasure: number;
  onSelectNote: (measureIndex: number, note: TabNote) => void;
  onCellClick: (measureIndex: number, stringNumber: GuitarStringNumber, beat: number) => void;
  onUpdateNoteFret: (measureIndex: number, noteId: string, fret: number | null) => void;
  onUpdateNoteDuration: (measureIndex: number, noteId: string, duration: number) => void;
  onDeleteNote: (measureIndex: number, noteId: string) => void;
  onUpdateMeasureChord: (measureIndex: number, chord: string) => void;
  onDuplicateMeasure: (measureIndex: number) => void;
  onDeleteMeasure: (measureIndex: number) => void;
  onUpdateMetadata: (patch: Partial<TabDocument['metadata']>) => void;
  onPreviewNote: (note: TabNote) => void;
}

const STRINGS: GuitarStringNumber[] = [1, 2, 3, 4, 5, 6];

export function TabEditor({
  tab,
  selectedNoteRef,
  playingPosition,
  loopEnabled,
  loopStartMeasure,
  loopEndMeasure,
  onSelectNote,
  onCellClick,
  onUpdateNoteFret,
  onUpdateNoteDuration,
  onDeleteNote,
  onUpdateMeasureChord,
  onDuplicateMeasure,
  onDeleteMeasure,
  onUpdateMetadata,
  onPreviewNote,
}: TabEditorProps) {
  const beatsPerMeasure = tab.metadata.timeSignature.beats;
  const stepsCount = Math.max(4, beatsPerMeasure * 2); // pasos de corchea (0.5 beat)
  const beatSlots = Array.from({ length: stepsCount }, (_, i) => i * 0.5);

  const selectedMeasure =
    selectedNoteRef !== null ? tab.measures[selectedNoteRef.measureIndex] : undefined;
  const selectedNote = selectedMeasure?.notes.find((n) => n.id === selectedNoteRef?.noteId);

  const currentTuningKey = tab.metadata.tuning.join(',');
  const activePreset = TUNING_PRESETS.find((p) => p.notes.join(',') === currentTuningKey);

  return (
    <section className="panel" aria-label="Editor de tablatura">
      {/* Cabecera de metadatos */}
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', flex: 1 }}>
          <input
            type="text"
            className="input"
            style={{ fontWeight: 600, minWidth: 210, flex: '1 1 220px', maxWidth: 360 }}
            value={tab.metadata.title}
            onChange={(e) => onUpdateMetadata({ title: e.target.value })}
            aria-label="Título de la tablatura"
          />

          <select
            className="select"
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
            className="select"
            value={activePreset?.id ?? 'standard'}
            onChange={(e) => {
              const preset = TUNING_PRESETS.find((p) => p.id === e.target.value);
              if (preset) {
                onUpdateMetadata({ tuning: [...preset.notes] });
              }
            }}
            aria-label="Afinación de guitarra"
          >
            {TUNING_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="shortcuts-bar" aria-hidden="true">
          <span>
            <span className="kbd">Espacio</span> Play
          </span>
          <span>
            <span className="kbd">L</span> Loop
          </span>
          <span>
            <span className="kbd">0-9</span> Traste
          </span>
          <span>
            <span className="kbd">Supr</span> Borrar
          </span>
          <span>
            <span className="kbd">Ctrl+Z</span> Deshacer
          </span>
        </div>
      </div>

      {/* Barra de inspección rápida de la nota seleccionada */}
      {selectedNote && selectedNoteRef && (
        <div className="note-inspector-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
            <span className="badge badge-primary">
              Compás {selectedNoteRef.measureIndex + 1} · Tiempo {selectedNote.beat + 1}
            </span>
            <span className="badge">
              Cuerda {selectedNote.string} ({getStringShortLabel(selectedNote.string, tab.metadata.tuning)})
            </span>
            <span className="badge badge-same">
              {selectedNote.fret !== null
                ? `${selectedNote.noteName}${selectedNote.octave ?? ''}`
                : 'Nota incierta (?)'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            <label className="slider-field">
              <span>Traste</span>
              <input
                type="number"
                className="input"
                style={{ width: 64, minHeight: 32, padding: '0.2rem 0.4rem' }}
                min={0}
                max={24}
                value={selectedNote.fret ?? ''}
                placeholder="?"
                onChange={(e) => {
                  const val = e.target.value.trim();
                  if (val === '') {
                    onUpdateNoteFret(selectedNoteRef.measureIndex, selectedNote.id, null);
                  } else {
                    const num = Math.max(0, Math.min(24, Number.parseInt(val, 10)));
                    if (Number.isFinite(num)) {
                      onUpdateNoteFret(selectedNoteRef.measureIndex, selectedNote.id, num);
                    }
                  }
                }}
              />
            </label>

            <select
              className="select"
              style={{ minHeight: 32, padding: '0.2rem 0.45rem' }}
              value={selectedNote.duration}
              onChange={(e) =>
                onUpdateNoteDuration(
                  selectedNoteRef.measureIndex,
                  selectedNote.id,
                  Number(e.target.value),
                )
              }
              aria-label="Duración de la nota"
              title={formatDurationLabel(selectedNote.duration)}
            >
              <option value={0.25}>1/16</option>
              <option value={0.5}>1/8 (Corchea)</option>
              <option value={1}>1/4 (Negra)</option>
              <option value={1.5}>1/4. (Puntillo)</option>
              <option value={2}>1/2 (Blanca)</option>
              <option value={3}>3/4 (Compás)</option>
            </select>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onPreviewNote(selectedNote)}
              disabled={selectedNote.fret === null}
              title="Escuchar nota"
            >
              <Volume2 size={14} />
              Sonar
            </button>

            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => onDeleteNote(selectedNoteRef.measureIndex, selectedNote.id)}
              title="Eliminar nota (Supr)"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Grilla de compases */}
      <div className="measures-grid">
        {tab.measures.map((measure, mIdx) => {
          const isInLoop =
            loopEnabled && mIdx >= loopStartMeasure && mIdx <= loopEndMeasure;
          const isPlayingHere = playingPosition?.measureIndex === mIdx;
          const playheadLeftPercent =
            isPlayingHere && playingPosition
              ? Math.min(98, (playingPosition.beat / beatsPerMeasure) * 100)
              : 0;

          return (
            <div
              key={measure.id}
              className={`measure-card ${isInLoop ? 'in-loop' : ''} ${isPlayingHere ? 'is-playing' : ''}`}
            >
              <div className="measure-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <span className="measure-num">#{mIdx + 1}</span>
                  <input
                    type="text"
                    className="chord-input"
                    value={measure.chord ?? ''}
                    placeholder="Acorde"
                    onChange={(e) => onUpdateMeasureChord(mIdx, e.target.value)}
                    aria-label={`Acorde del compás ${mIdx + 1}`}
                  />
                </div>
                <div className="measure-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onDuplicateMeasure(mIdx)}
                    title="Duplicar compás"
                    aria-label={`Duplicar compás ${mIdx + 1}`}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onDeleteMeasure(mIdx)}
                    disabled={tab.measures.length <= 1}
                    title="Eliminar compás"
                    aria-label={`Eliminar compás ${mIdx + 1}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div className="tab-staff">
                <div className="tab-string-labels" aria-hidden="true">
                  {STRINGS.map((s) => (
                    <span key={s}>{getStringShortLabel(s, tab.metadata.tuning)}</span>
                  ))}
                </div>

                <div className="tab-grid-area">
                  {isPlayingHere && (
                    <div
                      className="playhead-line"
                      style={{ left: `${playheadLeftPercent}%` }}
                    />
                  )}

                  {STRINGS.map((stringNum) => (
                    <div
                      key={stringNum}
                      className="tab-string-row"
                      style={{ gridTemplateColumns: `repeat(${stepsCount}, minmax(0, 1fr))` }}
                    >
                      {beatSlots.map((slotBeat) => {
                        const note = measure.notes.find(
                          (n) =>
                            n.string === stringNum &&
                            Math.abs(n.beat - slotBeat) < 0.15,
                        );
                        const isSelected =
                          selectedNoteRef?.measureIndex === mIdx &&
                          selectedNoteRef?.noteId === note?.id;

                        return (
                          <button
                            key={slotBeat}
                            type="button"
                            className="tab-cell-btn"
                            onClick={() => {
                              if (note) {
                                onSelectNote(mIdx, note);
                              } else {
                                onCellClick(mIdx, stringNum, slotBeat);
                              }
                            }}
                            title={
                              note
                                ? `Cuerda ${stringNum}, traste ${note.fret ?? '?'} (${note.noteName}${note.octave ?? ''}) — clic para sonar y ver diapasón`
                                : `Insertar nota en cuerda ${stringNum}, tiempo ${slotBeat + 1}`
                            }
                          >
                            {note && (
                              <span
                                className={`tab-note-chip ${isSelected ? 'selected' : ''} ${
                                  note.uncertain || note.fret === null ? 'uncertain' : ''
                                }`}
                              >
                                {note.fret !== null ? note.fret : '?'}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {!selectedNote && (
        <p style={{ margin: '0.7rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <PlusCircle size={14} />
          Haz clic en cualquier número para escucharlo y ver sus equivalencias en el diapasón, o haz clic en un espacio vacío para insertar una nota.
        </p>
      )}
    </section>
  );
}
