import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Upload,
  ScanLine,
  Crop,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  AlertTriangle,
  ClipboardPaste,
} from 'lucide-react';
import type { TabDocument, TabMeasure, TimeSignature } from '../types/tab';
import {
  generateSampleSongsterrImage,
  scanTabImage,
  type CropRegion,
  type ScannerImageItem,
} from '../engine/tabScanner';
import { STANDARD_TUNING } from '../engine/guitarTheory';
import { ImageCropModal } from './ImageCropModal';

interface TabScannerProps {
  onExtractedTab: (doc: TabDocument, summary: string) => void;
  incomingPastedFile?: File | null;
  onConsumeIncomingPastedFile?: () => void;
}

export function TabScanner({
  onExtractedTab,
  incomingPastedFile,
  onConsumeIncomingPastedFile,
}: TabScannerProps) {
  const [images, setImages] = useState<ScannerImageItem[]>([]);
  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [croppingItem, setCroppingItem] = useState<{
    item: ScannerImageItem;
    isNew: boolean;
  } | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [timeSignature, setTimeSignature] = useState<TimeSignature>({ beats: 3, beatValue: 4 });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const croppedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeImage = images.find((img) => img.id === activeImageId) ?? images[0] ?? null;

  // Renderizar la vista recortada nítida en el área principal
  useEffect(() => {
    const canvas = croppedCanvasRef.current;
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

      canvas.width = sw;
      canvas.height = sh;
      ctx.clearRect(0, 0, sw, sh);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    };
    img.src = activeImage.dataUrl;
  }, [activeImage]);

  const loadImageFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    setErrorText(null);
    const loaded: ScannerImageItem[] = [];

    for (const file of files) {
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
        im.onerror = () => resolve({ w: 900, h: 320 });
        im.src = dataUrl;
      });
      loaded.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name || `captura-${new Date().toLocaleTimeString().replace(/:/g, '-')}.png`,
        dataUrl,
        width: dims.w,
        height: dims.h,
        crop: { top: 0.04, bottom: 0.96, left: 0.02, right: 0.98 },
      });
    }

    if (loaded.length === 1) {
      setCroppingItem({ item: loaded[0], isNew: true });
    } else if (loaded.length > 1) {
      setImages((prev) => [...prev, ...loaded]);
      setActiveImageId(loaded[0].id);
      setCroppingItem({ item: loaded[0], isNew: false });
    }
  }, []);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    await loadImageFiles(Array.from(fileList));
  };

  // Recibir imagen pegada globalmente desde App (Ctrl+V en cualquier pestaña)
  useEffect(() => {
    if (!incomingPastedFile) return;
    void loadImageFiles([incomingPastedFile]);
    onConsumeIncomingPastedFile?.();
  }, [incomingPastedFile, loadImageFiles, onConsumeIncomingPastedFile]);

  const handlePasteFromClipboardButton = async () => {
    setErrorText(null);
    if (!navigator.clipboard || !navigator.clipboard.read) {
      setErrorText('Presiona Ctrl + V directamente en la página para pegar tu captura de Win + Shift + S.');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      const pastedFiles: File[] = [];
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          pastedFiles.push(
            new File([blob], `recorte-${Date.now()}.png`, { type: imgType }),
          );
        }
      }
      if (pastedFiles.length === 0) {
        setErrorText('No hay ninguna imagen en el portapapeles. Toma una captura con Win + Shift + S y vuelve a intentar.');
      } else {
        await loadImageFiles(pastedFiles);
      }
    } catch {
      setErrorText('Usa Ctrl + V directamente para pegar la captura del portapapeles.');
    }
  };

  const handleLoadSample = () => {
    setErrorText(null);
    const sample = generateSampleSongsterrImage();
    setCroppingItem({ item: sample, isNew: true });
  };

  const handleConfirmCrop = (nextCrop: CropRegion) => {
    if (!croppingItem) return;
    const updated: ScannerImageItem = { ...croppingItem.item, crop: nextCrop };
    if (croppingItem.isNew) {
      setImages((prev) => [...prev, updated]);
    } else {
      setImages((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    }
    setActiveImageId(updated.id);
    setCroppingItem(null);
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
    if (activeImageId === id) setActiveImageId(null);
  };

  const handleExtractTab = async () => {
    if (images.length === 0 || isScanning) return;
    setIsScanning(true);
    setErrorText(null);
    setProgressText('Iniciando OCR...');

    try {
      const combinedMeasures: TabMeasure[] = [];
      let totalNotes = 0;
      let totalUncertain = 0;

      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        const res = await scanTabImage(img, {
          tuning: STANDARD_TUNING,
          timeSignature,
          startMeasureIndex: combinedMeasures.length,
          onProgress: (pct, status) => {
            const prefix = images.length > 1 ? `[${i + 1}/${images.length}] ` : '';
            setProgressText(`${prefix}${status} (${pct}%)`);
          },
        });
        combinedMeasures.push(...res.measures);
        totalNotes += res.detectedNotesCount;
        totalUncertain += res.uncertainCount;
      }

      if (combinedMeasures.length === 0) {
        setErrorText('No se pudieron extraer compases. Intenta ajustar el recorte a las 6 líneas de TAB.');
        return;
      }

      const now = new Date().toISOString();
      const firstName = images[0].name.replace(/\.[^.]+$/, '');
      const doc: TabDocument = {
        id: `tab-${Date.now()}`,
        schemaVersion: 1,
        metadata: {
          title: firstName || 'Tablatura escaneada',
          tuning: [...STANDARD_TUNING],
          timeSignature,
          bpm: 96,
          createdAt: now,
          updatedAt: now,
        },
        measures: combinedMeasures.map((m, idx) => ({ ...m, index: idx })),
      };

      const uncertainNote =
        totalUncertain > 0
          ? ` (${totalUncertain} con "?" listas para corregir con un clic)`
          : '';
      onExtractedTab(
        doc,
        `Extracción lista: ${totalNotes} notas detectadas${uncertainNote}.`,
      );
    } catch {
      setErrorText('Ocurrió un error al analizar la captura. Inténtalo de nuevo.');
    } finally {
      setIsScanning(false);
      setProgressText('');
    }
  };

  return (
    <div className="scanner-simple-flow">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Estado inicial limpio: subir captura */}
      {images.length === 0 ? (
        <section className="panel scanner-dropzone">
          <ScanLine size={34} style={{ color: 'var(--accent-primary)' }} />
          <h2 style={{ margin: '0.25rem 0 0', fontSize: '1.1rem' }}>
            Escanea tu captura de tablatura
          </h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem', maxWidth: 480 }}>
            Toma una captura con <span className="kbd">Win + Shift + S</span> y pégala directamente con{' '}
            <span className="kbd">Ctrl + V</span>, o sube una imagen de Songsterr / Songscription.
          </p>
          {errorText && (
            <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--accent-danger)' }}>
              {errorText}
            </p>
          )}
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => void handlePasteFromClipboardButton()}
            >
              <ClipboardPaste size={17} />
              Pegar captura (Ctrl+V)
            </button>
            <button
              type="button"
              className="btn btn-lg"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={17} />
              Subir archivo
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleLoadSample}
            >
              <Sparkles size={15} />
              Ejemplo 3/4
            </button>
          </div>
        </section>
      ) : (
        /* Vista principal tras recortar: imagen nítida + botón grande "Extraer TAB" justo debajo */
        <section className="panel scanner-ready-panel">
          <div className="panel-header" style={{ marginBottom: '0.6rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span className="badge badge-primary">
                {images.length} {images.length === 1 ? 'captura lista' : 'capturas en cola'}
              </span>
              <select
                className="select"
                style={{ minHeight: 32, padding: '0.2rem 0.5rem' }}
                value={`${timeSignature.beats}/${timeSignature.beatValue}`}
                onChange={(e) => {
                  const [b, bv] = e.target.value.split('/').map(Number);
                  setTimeSignature({ beats: b, beatValue: bv });
                }}
                aria-label="Compás"
              >
                <option value="3/4">3/4</option>
                <option value="4/4">4/4</option>
                <option value="6/8">6/8</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              {activeImage && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setCroppingItem({ item: activeImage, isNew: false })}
                >
                  <Crop size={14} />
                  Ajustar recorte
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void handlePasteFromClipboardButton()}
              >
                <ClipboardPaste size={14} />
                Pegar (Ctrl+V)
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} />
                Añadir otra
              </button>
            </div>
          </div>

          {/* Tira compacta si hay varias capturas */}
          {images.length > 1 && (
            <div className="scanner-queue" style={{ marginBottom: '0.7rem' }}>
              {images.map((item, idx) => (
                <div
                  key={item.id}
                  className={`queue-thumb ${activeImage?.id === item.id ? 'active' : ''}`}
                  onClick={() => setActiveImageId(item.id)}
                >
                  <img src={item.dataUrl} alt={item.name} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.74rem', fontWeight: 600 }}>#{idx + 1}</span>
                    <div style={{ display: 'flex', gap: 2 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveImage(item.id, -1);
                        }}
                      >
                        <ArrowLeft size={12} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={idx === images.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveImage(item.id, 1);
                        }}
                      >
                        <ArrowRight size={12} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeImage(item.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Captura recortada grande y nítida */}
          <div className="scanner-preview-frame">
            <canvas ref={croppedCanvasRef} />
          </div>

          {errorText && (
            <p
              style={{
                margin: '0.6rem 0 0',
                fontSize: '0.84rem',
                color: 'var(--accent-danger)',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <AlertTriangle size={15} />
              {errorText}
            </p>
          )}

          {/* Botón grande y obvio justo DEBAJO de la captura */}
          <div className="scanner-extract-cta">
            <button
              type="button"
              className="btn btn-primary btn-xl"
              disabled={isScanning}
              onClick={() => void handleExtractTab()}
            >
              <ScanLine size={19} />
              {isScanning ? progressText || 'Extrayendo TAB...' : 'Extraer TAB'}
            </button>
          </div>
        </section>
      )}

      {/* Modal interactivo de recorte tipo galería */}
      {croppingItem && (
        <ImageCropModal
          imageUrl={croppingItem.item.dataUrl}
          imageName={croppingItem.item.name}
          initialCrop={croppingItem.item.crop}
          onConfirm={handleConfirmCrop}
          onCancel={() => setCroppingItem(null)}
        />
      )}
    </div>
  );
}
