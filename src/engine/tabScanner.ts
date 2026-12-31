import type {
  GuitarStringNumber,
  TabMeasure,
  TabNote,
  TimeSignature,
} from '../types/tab';
import { positionToNote, STANDARD_TUNING } from './guitarTheory';

export interface CropRegion {
  /** Valores normalizados 0..1 */
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ScannerImageItem {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  crop: CropRegion;
}

export interface DetectedNoteBox {
  x: number;
  y: number;
  w: number;
  h: number;
  string: GuitarStringNumber;
  fret: number | null;
  confidence: number;
}

export interface ScanOverlayData {
  croppedWidth: number;
  croppedHeight: number;
  staffGroups: number[][];
  barlinesX: number[];
  noteBoxes: DetectedNoteBox[];
}

export interface ScanImageResult {
  imageId: string;
  measures: TabMeasure[];
  overlay: ScanOverlayData;
  uncertainCount: number;
  detectedNotesCount: number;
  warnings: string[];
}

// Caché de plantillas 12x16 para dígitos 0-9 generadas en canvas offscreen
let digitTemplatesCache: Float32Array[] | null = null;

function buildDigitTemplates(): Float32Array[] {
  if (digitTemplatesCache) return digitTemplatesCache;

  const w = 12;
  const h = 16;
  const templates: Float32Array[] = [];

  for (let d = 0; d <= 9; d++) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const vec = new Float32Array(w * h);

    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#000000';
      ctx.font = '700 13px Arial, Helvetica, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(d), w / 2, h / 2 + 0.5);

      const img = ctx.getImageData(0, 0, w, h).data;
      let sumSq = 0;
      for (let i = 0; i < w * h; i++) {
        const lum = (img[i * 4] + img[i * 4 + 1] + img[i * 4 + 2]) / 3;
        const ink = lum < 180 ? 1 : 0;
        vec[i] = ink;
        sumSq += ink * ink;
      }
      const norm = Math.sqrt(sumSq) || 1;
      for (let i = 0; i < vec.length; i++) vec[i] /= norm;
    }
    templates.push(vec);
  }

  digitTemplatesCache = templates;
  return templates;
}

function classifySingleDigit(
  binary: Uint8Array,
  imgW: number,
  x0: number,
  y0: number,
  bw: number,
  bh: number,
): { digit: number; confidence: number } {
  const templates = buildDigitTemplates();
  const tw = 12;
  const th = 16;
  const sample = new Float32Array(tw * th);
  let sumSq = 0;

  for (let ty = 0; ty < th; ty++) {
    const sy = Math.min(Math.floor(y0 + (ty / th) * bh), Math.floor(y0 + bh - 1));
    for (let tx = 0; tx < tw; tx++) {
      const sx = Math.min(Math.floor(x0 + (tx / tw) * bw), Math.floor(x0 + bw - 1));
      const val = binary[sy * imgW + sx] ? 1 : 0;
      sample[ty * tw + tx] = val;
      sumSq += val * val;
    }
  }

  if (sumSq < 4) {
    return { digit: 0, confidence: 0 };
  }

  const norm = Math.sqrt(sumSq);
  for (let i = 0; i < sample.length; i++) sample[i] /= norm;

  let bestDigit = 0;
  let bestScore = -1;
  for (let d = 0; d <= 9; d++) {
    const tpl = templates[d];
    let dot = 0;
    for (let i = 0; i < sample.length; i++) {
      dot += sample[i] * tpl[i];
    }
    if (dot > bestScore) {
      bestScore = dot;
      bestDigit = d;
    }
  }

  return { digit: bestDigit, confidence: Math.max(0, Math.min(1, bestScore)) };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen.'));
    img.src = src;
  });
}

/**
 * Agrupa líneas horizontales detectadas en sistemas de 6 cuerdas equidistantes.
 */
function groupIntoSixStringStaves(lineYs: number[]): number[][] {
  if (lineYs.length < 6) return [];
  const groups: number[][] = [];
  let i = 0;
  while (i + 5 < lineYs.length) {
    const slice = lineYs.slice(i, i + 6);
    const diffs = [
      slice[1] - slice[0],
      slice[2] - slice[1],
      slice[3] - slice[2],
      slice[4] - slice[3],
      slice[5] - slice[4],
    ];
    const avg = diffs.reduce((a, b) => a + b, 0) / 5;
    const isRegular = avg >= 6 && diffs.every((d) => Math.abs(d - avg) <= Math.max(4, avg * 0.35));
    if (isRegular) {
      groups.push(slice);
      i += 6;
    } else {
      i += 1;
    }
  }
  return groups;
}

/**
 * Pipeline de extracción de tablatura (6 cuerdas) desde una captura de pantalla.
 * Detecta fondo claro u oscuro, líneas de las 6 cuerdas, barras de compás y números de traste.
 */
export async function scanTabImage(
  item: ScannerImageItem,
  options: {
    tuning?: string[];
    timeSignature?: TimeSignature;
    startMeasureIndex?: number;
  } = {},
): Promise<ScanImageResult> {
  const tuning = options.tuning ?? STANDARD_TUNING;
  const timeSignature = options.timeSignature ?? { beats: 3, beatValue: 4 };
  const startMeasureIndex = options.startMeasureIndex ?? 0;
  const warnings: string[] = [];

  const img = await loadImageElement(item.dataUrl);
  const sx = Math.floor(item.crop.left * img.naturalWidth);
  const sy = Math.floor(item.crop.top * img.naturalHeight);
  const sw = Math.max(16, Math.floor((item.crop.right - item.crop.left) * img.naturalWidth));
  const sh = Math.max(16, Math.floor((item.crop.bottom - item.crop.top) * img.naturalHeight));

  // Escalamos a un ancho manejable para rapidez y precisión consistente
  const maxWidth = 1100;
  const scale = sw > maxWidth ? maxWidth / sw : 1;
  const w = Math.max(16, Math.round(sw * scale));
  const h = Math.max(16, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D no disponible en este navegador.');
  }

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // 1. Escala de grises + detección de polaridad (fondo claro vs oscuro)
  const gray = new Uint8Array(w * h);
  let meanLum = 0;
  for (let i = 0; i < w * h; i++) {
    const lum = Math.round(
      0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2],
    );
    gray[i] = lum;
    meanLum += lum;
  }
  meanLum /= w * h;
  const isDarkBg = meanLum < 120;

  // 2. Binarización adaptativa simple (1 = tinta/trazo, 0 = fondo)
  const binary = new Uint8Array(w * h);
  const threshold = isDarkBg ? meanLum + 32 : meanLum - 35;
  for (let i = 0; i < w * h; i++) {
    binary[i] = isDarkBg ? (gray[i] > threshold ? 1 : 0) : gray[i] < threshold ? 1 : 0;
  }

  // 3. Proyección horizontal para encontrar las 6 líneas de la tablatura
  const rowCounts = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let count = 0;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      count += binary[rowOff + x];
    }
    rowCounts[y] = count / w;
  }

  const candidateLineYs: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    if (rowCounts[y] >= 0.38 && rowCounts[y] >= rowCounts[y - 1] && rowCounts[y] >= rowCounts[y + 1]) {
      if (candidateLineYs.length === 0 || y - candidateLineYs[candidateLineYs.length - 1] >= 4) {
        candidateLineYs.push(y);
      }
    }
  }

  let staffGroups = groupIntoSixStringStaves(candidateLineYs);

  // Fallback razonable si no se detectaron 6 líneas limpias
  if (staffGroups.length === 0) {
    warnings.push(
      'No se detectaron claramente las 6 líneas de TAB; se aplicó una rejilla estimada para corrección rápida.',
    );
    const topY = Math.round(h * 0.25);
    const spacing = Math.max(10, Math.round((h * 0.55) / 5));
    staffGroups = [[0, 1, 2, 3, 4, 5].map((i) => Math.min(h - 2, topY + i * spacing))];
  }

  const measures: TabMeasure[] = [];
  const allBarlinesX: number[] = [];
  const noteBoxes: DetectedNoteBox[] = [];
  let uncertainCount = 0;
  let detectedNotesCount = 0;

  staffGroups.forEach((lines, staffIdx) => {
    const topLine = lines[0];
    const bottomLine = lines[5];
    const staffHeight = Math.max(12, bottomLine - topLine);
    const lineSpacing = staffHeight / 5;

    // 4. Detección de barras verticales de compás dentro de este sistema
    const barlines: number[] = [];
    for (let x = Math.round(w * 0.04); x < Math.round(w * 0.98); x++) {
      let verticalInk = 0;
      for (let y = topLine; y <= bottomLine; y++) {
        if (binary[y * w + x]) verticalInk++;
      }
      if (verticalInk / (staffHeight + 1) >= 0.82) {
        if (barlines.length === 0 || x - barlines[barlines.length - 1] > Math.max(24, w * 0.06)) {
          barlines.push(x);
        }
      }
    }

    // Construimos segmentos de compás [xStart, xEnd]
    const segments: Array<[number, number]> = [];
    const usableBars = barlines.filter((x) => x > w * 0.06 && x < w * 0.97);
    if (usableBars.length >= 2) {
      for (let b = 0; b < usableBars.length - 1; b++) {
        if (usableBars[b + 1] - usableBars[b] > w * 0.08) {
          segments.push([usableBars[b], usableBars[b + 1]]);
        }
      }
    } else if (usableBars.length === 1) {
      segments.push([Math.round(w * 0.06), usableBars[0]]);
      if (w * 0.96 - usableBars[0] > w * 0.12) {
        segments.push([usableBars[0], Math.round(w * 0.96)]);
      }
    } else {
      // Dividir en 2 compases por defecto si no se distinguen barras
      const left = Math.round(w * 0.08);
      const right = Math.round(w * 0.95);
      const mid = Math.round((left + right) / 2);
      segments.push([left, mid], [mid, right]);
    }

    usableBars.forEach((bx) => allBarlinesX.push(bx));

    // 5. Copia de imagen sin las líneas horizontales de cuerda para aislar números
    const digitsOnly = new Uint8Array(binary);
    for (const ly of lines) {
      for (let dy = -1; dy <= 1; dy++) {
        const y = ly + dy;
        if (y < 0 || y >= h) continue;
        for (let x = 0; x < w; x++) {
          // Borramos píxel de línea solo si NO tiene soporte vertical arriba y abajo (parte de un dígito)
          const above = y - 2 >= 0 ? binary[(y - 2) * w + x] : 0;
          const below = y + 2 < h ? binary[(y + 2) * w + x] : 0;
          if (!above && !below) {
            digitsOnly[y * w + x] = 0;
          }
        }
      }
    }

    // 6. Por cada compás y cada cuerda (1..6), detectar blobs de números de traste
    segments.forEach(([segStart, segEnd], segIdx) => {
      const mIndex = startMeasureIndex + measures.length;
      const measureNotes: TabNote[] = [];
      const padX = Math.max(4, Math.round((segEnd - segStart) * 0.04));
      const innerStart = segStart + padX;
      const innerEnd = Math.max(innerStart + 10, segEnd - padX);
      const innerSpan = innerEnd - innerStart;
      const halfBand = Math.max(4, Math.round(lineSpacing * 0.44));

      for (let sIdx = 0; sIdx < 6; sIdx++) {
        const stringNumber = (sIdx + 1) as GuitarStringNumber;
        const centerY = lines[sIdx];
        const yTop = Math.max(0, centerY - halfBand);
        const yBot = Math.min(h - 1, centerY + halfBand);

        // Proyección vertical en la banda de esta cuerda
        let inBlob = false;
        let blobStart = 0;
        const blobs: Array<[number, number]> = [];

        for (let x = innerStart; x <= innerEnd; x++) {
          let colInk = 0;
          for (let y = yTop; y <= yBot; y++) {
            colInk += digitsOnly[y * w + x];
          }
          if (colInk >= 2) {
            if (!inBlob) {
              inBlob = true;
              blobStart = x;
            }
          } else if (inBlob) {
            if (x - blobStart >= 3) {
              blobs.push([blobStart, x - 1]);
            }
            inBlob = false;
          }
        }
        if (inBlob && innerEnd - blobStart >= 3) {
          blobs.push([blobStart, innerEnd]);
        }

        // Fusionar blobs muy cercanos (ej. números de 2 dígitos como "12")
        const merged: Array<[number, number]> = [];
        for (const [b0, b1] of blobs) {
          const prev = merged[merged.length - 1];
          if (prev && b0 - prev[1] <= Math.max(3, Math.round(lineSpacing * 0.25)) && b1 - prev[0] <= lineSpacing * 1.45) {
            prev[1] = b1;
          } else {
            merged.push([b0, b1]);
          }
        }

        for (const [bx0, bx1] of merged) {
          const bw = bx1 - bx0 + 1;
          if (bw > lineSpacing * 1.8) continue; // Probablemente símbolo TAB o texto no numérico

          // Recortar verticalmente al ink real
          let minY = yBot;
          let maxY = yTop;
          for (let y = yTop; y <= yBot; y++) {
            for (let x = bx0; x <= bx1; x++) {
              if (digitsOnly[y * w + x]) {
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
          const actualH = maxY - minY + 1;
          if (actualH < Math.max(4, lineSpacing * 0.35)) continue;

          // Clasificar 1 o 2 dígitos
          let detectedFret: number | null = null;
          let confidence = 0;

          if (bw > actualH * 0.95) {
            // Posible número de 2 dígitos (10-24)
            const midX = Math.floor((bx0 + bx1) / 2);
            const leftRes = classifySingleDigit(digitsOnly, w, bx0, minY, midX - bx0 + 1, actualH);
            const rightRes = classifySingleDigit(digitsOnly, w, midX + 1, minY, bx1 - midX, actualH);
            confidence = (leftRes.confidence + rightRes.confidence) / 2;
            const value = leftRes.digit * 10 + rightRes.digit;
            if (confidence >= 0.42 && value >= 10 && value <= 24) {
              detectedFret = value;
            }
          } else {
            const res = classifySingleDigit(digitsOnly, w, bx0, minY, bw, actualH);
            confidence = res.confidence;
            if (confidence >= 0.42) {
              detectedFret = res.digit;
            }
          }

          const centerX = (bx0 + bx1) / 2;
          const ratio = Math.max(0, Math.min(0.99, (centerX - innerStart) / innerSpan));
          // Cuantizamos a pasos de corchea (0.5 beat) según el compás (ej. 3/4 -> 6 pasos)
          const stepsPerMeasure = timeSignature.beats * 2;
          const quantizedBeat = Math.floor(ratio * stepsPerMeasure) / 2;

          const uncertain = detectedFret === null;
          if (uncertain) uncertainCount++;
          detectedNotesCount++;

          let noteName = '?';
          let octave: number | null = null;
          if (detectedFret !== null) {
            const info = positionToNote(stringNumber, detectedFret, tuning);
            noteName = info.noteName;
            octave = info.octave;
          }

          measureNotes.push({
            id: `scan-${item.id}-${staffIdx}-${segIdx}-s${stringNumber}-${bx0}`,
            string: stringNumber,
            fret: detectedFret,
            beat: quantizedBeat,
            duration: 0.5,
            noteName,
            octave,
            uncertain,
          });

          noteBoxes.push({
            x: bx0,
            y: minY,
            w: bw,
            h: actualH,
            string: stringNumber,
            fret: detectedFret,
            confidence,
          });
        }
      }

      // Evitar colisiones exactas (misma cuerda + mismo beat)
      const deduped: TabNote[] = [];
      for (const note of measureNotes) {
        if (!deduped.some((n) => n.string === note.string && n.beat === note.beat)) {
          deduped.push(note);
        }
      }
      deduped.sort((a, b) => a.beat - b.beat || a.string - b.string);

      measures.push({
        id: `scan-m-${item.id}-${mIndex}`,
        index: mIndex,
        chord: undefined,
        notes: deduped,
      });
    });
  });

  if (detectedNotesCount === 0) {
    warnings.push(
      'No se reconocieron números con suficiente contraste. Ajusta el recorte al sistema de 6 líneas o edita directamente en la tabla.',
    );
  }

  return {
    imageId: item.id,
    measures,
    overlay: {
      croppedWidth: w,
      croppedHeight: h,
      staffGroups,
      barlinesX: allBarlinesX,
      noteBoxes,
    },
    uncertainCount,
    detectedNotesCount,
    warnings,
  };
}

/**
 * Genera una captura de ejemplo estilo Songsterr en 3/4 con cifrado arriba y 6 líneas de TAB
 * para probar el escáner inmediatamente sin subir archivos externos.
 */
export function generateSampleSongsterrImage(): ScannerImageItem {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Cabecera de cifrado y compás
    ctx.fillStyle = '#1e293b';
    ctx.font = '700 18px Arial, sans-serif';
    ctx.fillText('Em', 110, 44);
    ctx.fillText('Am', 385, 44);
    ctx.fillText('B7', 660, 44);
    ctx.font = '600 13px Arial, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText('3/4  ·  ♩= 96', 24, 38);

    const startY = 72;
    const spacing = 22;
    const leftX = 64;
    const rightX = 924;

    // 6 líneas de TAB
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    for (let s = 0; s < 6; s++) {
      const y = startY + s * spacing;
      ctx.beginPath();
      ctx.moveTo(leftX, y);
      ctx.lineTo(rightX, y);
      ctx.stroke();
    }

    // Barras de compás (3 compases en 3/4)
    const bars = [leftX, 348, 636, rightX];
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    for (const bx of bars) {
      ctx.beginPath();
      ctx.moveTo(bx, startY);
      ctx.lineTo(bx, startY + 5 * spacing);
      ctx.stroke();
    }

    const drawFret = (measureIdx: number, beat: number, stringNum: number, fret: number) => {
      const segLeft = bars[measureIdx] + 24;
      const segRight = bars[measureIdx + 1] - 24;
      const x = segLeft + (beat / 3) * (segRight - segLeft);
      const y = startY + (stringNum - 1) * spacing;
      const label = String(fret);
      const boxW = label.length > 1 ? 22 : 14;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - boxW / 2, y - 9, boxW, 18);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 16px Arial, Helvetica, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y + 0.5);
    };

    // Compás 1 (Em)
    drawFret(0, 0, 6, 0);
    drawFret(0, 0, 1, 7);
    drawFret(0, 0.5, 2, 0);
    drawFret(0, 1, 3, 0);
    drawFret(0, 1.5, 1, 7);
    drawFret(0, 2, 2, 0);
    drawFret(0, 2.5, 1, 5);

    // Compás 2 (Am)
    drawFret(1, 0, 5, 0);
    drawFret(1, 0, 1, 5);
    drawFret(1, 0.5, 2, 5);
    drawFret(1, 1, 3, 5);
    drawFret(1, 1.5, 1, 8);
    drawFret(1, 2, 2, 5);
    drawFret(1, 2.5, 1, 7);

    // Compás 3 (B7)
    drawFret(2, 0, 5, 2);
    drawFret(2, 0, 1, 7);
    drawFret(2, 0.5, 2, 4);
    drawFret(2, 1, 3, 4);
    drawFret(2, 1.5, 1, 5);
    drawFret(2, 2, 2, 4);
    drawFret(2, 2.5, 1, 2);
  }

  return {
    id: `sample-capture-${Date.now()}`,
    name: 'captura-ejemplo-3-4.png',
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
    crop: { top: 0.12, bottom: 0.94, left: 0.04, right: 0.98 },
  };
}
