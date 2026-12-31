import { createWorker, PSM, type Worker } from 'tesseract.js';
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
  usedTesseract: boolean;
}

// Worker singleton de Tesseract.js para reutilizar entre extracciones
let sharedWorkerPromise: Promise<Worker> | null = null;

async function getTesseractWorker(): Promise<Worker | null> {
  if (typeof window === 'undefined') return null;
  try {
    if (!sharedWorkerPromise) {
      sharedWorkerPromise = (async () => {
        const worker = await createWorker('eng');
        await worker.setParameters({
          tessedit_char_whitelist: '0123456789',
          tessedit_pageseg_mode: PSM.SINGLE_WORD,
        });
        return worker;
      })();
    }
    return await sharedWorkerPromise;
  } catch {
    sharedWorkerPromise = null;
    return null;
  }
}

/**
 * Calcula el umbral óptimo de Otsu para binarizar escala de grises (0..255).
 */
export function computeOtsuThreshold(gray: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) {
    hist[gray[i]]++;
  }
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let bestThreshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const diff = mB - mF;
    const betweenVar = wB * wF * diff * diff;
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      bestThreshold = t;
    }
  }
  return bestThreshold;
}

// Plantillas multi-fuente (fallback instantáneo si Tesseract falla u offline)
let multiFontTemplatesCache: Array<{ digit: number; vec: Float32Array }> | null = null;

function buildMultiFontTemplates(): Array<{ digit: number; vec: Float32Array }> {
  if (multiFontTemplatesCache) return multiFontTemplatesCache;

  const fonts = [
    '700 22px Arial, Helvetica, sans-serif',
    '600 22px "Segoe UI", Roboto, sans-serif',
    '700 22px Verdana, Geneva, sans-serif',
    '500 22px Arial, sans-serif',
  ];
  const tw = 14;
  const th = 20;
  const list: Array<{ digit: number; vec: Float32Array }> = [];

  for (const font of fonts) {
    for (let d = 0; d <= 9; d++) {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      const ctx = c.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 32, 32);
      ctx.fillStyle = '#000000';
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(d), 16, 16);

      const img = ctx.getImageData(0, 0, 32, 32).data;
      let minX = 32;
      let maxX = 0;
      let minY = 32;
      let maxY = 0;
      const mask = new Uint8Array(32 * 32);
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          const i = (y * 32 + x) * 4;
          const lum = (img[i] + img[i + 1] + img[i + 2]) / 3;
          if (lum < 190) {
            mask[y * 32 + x] = 1;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX <= minX || maxY <= minY) continue;

      const vec = new Float32Array(tw * th);
      let sumSq = 0;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      for (let ty = 0; ty < th; ty++) {
        const sy = Math.min(maxY, minY + Math.floor((ty / th) * bh));
        for (let tx = 0; tx < tw; tx++) {
          const sx = Math.min(maxX, minX + Math.floor((tx / tw) * bw));
          const v = mask[sy * 32 + sx];
          vec[ty * tw + tx] = v;
          sumSq += v * v;
        }
      }
      const norm = Math.sqrt(sumSq) || 1;
      for (let i = 0; i < vec.length; i++) vec[i] /= norm;
      list.push({ digit: d, vec });
    }
  }

  multiFontTemplatesCache = list;
  return list;
}

function classifySingleDigitFallback(
  binary: Uint8Array,
  imgW: number,
  x0: number,
  y0: number,
  bw: number,
  bh: number,
): { digit: number; confidence: number } {
  const templates = buildMultiFontTemplates();
  const tw = 14;
  const th = 20;
  const sample = new Float32Array(tw * th);
  let sumSq = 0;

  for (let ty = 0; ty < th; ty++) {
    const sy = Math.min(y0 + bh - 1, y0 + Math.floor((ty / th) * bh));
    for (let tx = 0; tx < tw; tx++) {
      const sx = Math.min(x0 + bw - 1, x0 + Math.floor((tx / tw) * bw));
      const v = binary[sy * imgW + sx] ? 1 : 0;
      sample[ty * tw + tx] = v;
      sumSq += v * v;
    }
  }

  if (sumSq < 4) return { digit: 0, confidence: 0 };
  const norm = Math.sqrt(sumSq);
  for (let i = 0; i < sample.length; i++) sample[i] /= norm;

  let bestDigit = 0;
  let bestScore = -1;
  for (const tpl of templates) {
    let dot = 0;
    for (let i = 0; i < sample.length; i++) {
      dot += sample[i] * tpl.vec[i];
    }
    if (dot > bestScore) {
      bestScore = dot;
      bestDigit = tpl.digit;
    }
  }

  return { digit: bestDigit, confidence: Math.max(0, Math.min(1, bestScore)) };
}

/**
 * Crea un canvas en escala de grises suavizado (altura objetivo ~48px) con alto contraste
 * y margen blanco generoso: el formato óptimo para el motor LSTM de Tesseract.js.
 */
function buildSmoothGrayscaleDigitCanvas(
  gray: Uint8Array,
  isDarkBg: boolean,
  imgW: number,
  imgH: number,
  x0: number,
  y0: number,
  bw: number,
  bh: number,
): HTMLCanvasElement {
  // Pequeño margen de 1px para no cortar antialiasing de bordes
  const rx0 = Math.max(0, x0 - 1);
  const ry0 = Math.max(0, y0 - 1);
  const rx1 = Math.min(imgW - 1, x0 + bw);
  const ry1 = Math.min(imgH - 1, y0 + bh);
  const rw = rx1 - rx0 + 1;
  const rh = ry1 - ry0 + 1;

  // Mini canvas fuente en escala de grises normalizada (tinta negra sobre fondo blanco)
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = rw;
  srcCanvas.height = rh;
  const sCtx = srcCanvas.getContext('2d');

  if (sCtx) {
    const imgData = sCtx.createImageData(rw, rh);
    let minV = 255;
    let maxV = 0;
    const vals = new Uint8Array(rw * rh);

    for (let dy = 0; dy < rh; dy++) {
      const rowOff = (ry0 + dy) * imgW;
      for (let dx = 0; dx < rw; dx++) {
        const raw = gray[rowOff + rx0 + dx];
        const v = isDarkBg ? 255 - raw : raw;
        vals[dy * rw + dx] = v;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }

    const span = Math.max(1, maxV - minV);
    for (let i = 0; i < vals.length; i++) {
      // Preservar trazos finos anti-aliased (clave para que el "4" y el "6" no pierdan curvas ni diagonales)
      const norm = (vals[i] - minV) / span;
      const enhanced =
        norm > 0.84 ? 255 : norm < 0.34 ? 0 : Math.round(((norm - 0.34) / 0.5) * 255);
      const p = i * 4;
      imgData.data[p] = enhanced;
      imgData.data[p + 1] = enhanced;
      imgData.data[p + 2] = enhanced;
      imgData.data[p + 3] = 255;
    }
    sCtx.putImageData(imgData, 0, 0);
  }

  // Escalar suavemente a altura objetivo ~48px (rango óptimo de Tesseract LSTM)
  const scale = Math.max(3, Math.min(6, Math.ceil(48 / Math.max(1, rh))));
  const pad = 20;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = rw * scale + pad * 2;
  outCanvas.height = rh * scale + pad * 2;
  const oCtx = outCanvas.getContext('2d');

  if (oCtx) {
    oCtx.fillStyle = '#ffffff';
    oCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    oCtx.drawImage(srcCanvas, 0, 0, rw, rh, pad, pad, rw * scale, rh * scale);
  }

  return outCanvas;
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
 * Agrupa líneas horizontales consecutivas en bloques equidistantes y selecciona
 * EXCLUSIVAMENTE los bloques de 6 líneas (TAB), ignorando pentagramas de 5 líneas.
 */
function extractSixStringTabStaves(lineCenters: number[]): number[][] {
  if (lineCenters.length < 6) return [];

  // 1. Segmentar en clusters de líneas equidistantes
  const clusters: number[][] = [];
  let current: number[] = [lineCenters[0]];

  for (let i = 1; i < lineCenters.length; i++) {
    const gap = lineCenters[i] - lineCenters[i - 1];
    if (current.length === 1) {
      if (gap >= 6 && gap <= 65) {
        current.push(lineCenters[i]);
      } else {
        clusters.push(current);
        current = [lineCenters[i]];
      }
    } else {
      const avgGap =
        (current[current.length - 1] - current[0]) / (current.length - 1);
      if (Math.abs(gap - avgGap) <= Math.max(4, avgGap * 0.34)) {
        current.push(lineCenters[i]);
      } else {
        clusters.push(current);
        current = [lineCenters[i]];
      }
    }
  }
  clusters.push(current);

  const tabStaves: number[][] = [];
  for (const cluster of clusters) {
    if (cluster.length === 6) {
      // Exactamente 6 líneas: tablatura de guitarra
      tabStaves.push(cluster);
    } else if (cluster.length === 5) {
      // Pentagrama estándar de 5 líneas: ignorar explícitamente
      continue;
    } else if (cluster.length > 6) {
      // Si se pegaron líneas extra arriba (ej. pentagrama), tomamos las 6 inferiores
      tabStaves.push(cluster.slice(cluster.length - 6));
    }
  }

  return tabStaves;
}

/**
 * Pipeline mejorado de extracción de tablatura (6 cuerdas):
 * - Umbralización de Otsu (claro u oscuro)
 * - Filtro estricto de sistemas de 6 líneas (ignora pentagrama de 5 líneas)
 * - Limpieza quirúrgica de líneas de cuerda preservando trazos de dígitos
 * - Upscale 3x + padding blanco + OCR con Tesseract.js (whitelist 0-9) + fallback multi-fuente
 */
export async function scanTabImage(
  item: ScannerImageItem,
  options: {
    tuning?: string[];
    timeSignature?: TimeSignature;
    startMeasureIndex?: number;
    onProgress?: (percent: number, status: string) => void;
  } = {},
): Promise<ScanImageResult> {
  const tuning = options.tuning ?? STANDARD_TUNING;
  const timeSignature = options.timeSignature ?? { beats: 3, beatValue: 4 };
  const startMeasureIndex = options.startMeasureIndex ?? 0;
  const onProgress = options.onProgress;
  const warnings: string[] = [];

  onProgress?.(8, 'Preparando imagen...');
  const img = await loadImageElement(item.dataUrl);
  const sx = Math.floor(item.crop.left * img.naturalWidth);
  const sy = Math.floor(item.crop.top * img.naturalHeight);
  const sw = Math.max(16, Math.floor((item.crop.right - item.crop.left) * img.naturalWidth));
  const sh = Math.max(16, Math.floor((item.crop.bottom - item.crop.top) * img.naturalHeight));

  // Mantenemos buena resolución para que los dígitos no pierdan nitidez
  const maxWidth = 1400;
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

  // 1. Escala de grises con estiramiento de contraste e ignorando cursores de color (ej. línea turquesa de Songsterr)
  const rawGray = new Uint8Array(w * h);
  const isColoredOverlay = new Uint8Array(w * h);
  let sumL = 0;
  let countNonColored = 0;

  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    rawGray[i] = lum;
    if (maxC - minC > 42) {
      // Píxel muy saturado (cursor de reproducción verde/turquesa/azul/rojo): tratar como fondo
      isColoredOverlay[i] = 1;
    } else {
      sumL += lum;
      countNonColored++;
    }
  }

  const meanLum = countNonColored > 0 ? sumL / countNonColored : 240;
  const isDarkBg = meanLum < 126;
  const bgFillLum = isDarkBg ? 15 : 245;

  const gray = new Uint8Array(w * h);
  let minL = 255;
  let maxL = 0;
  for (let i = 0; i < w * h; i++) {
    const v = isColoredOverlay[i] ? bgFillLum : rawGray[i];
    gray[i] = v;
    if (v < minL) minL = v;
    if (v > maxL) maxL = v;
  }
  const range = Math.max(1, maxL - minL);
  if (range < 235) {
    for (let i = 0; i < gray.length; i++) {
      gray[i] = Math.min(255, Math.max(0, Math.round(((gray[i] - minL) / range) * 255)));
    }
  }

  const otsu = computeOtsuThreshold(gray);

  // 2. Binarización adaptada (1 = tinta/trazo, 0 = fondo)
  const binary = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    binary[i] = isDarkBg ? (gray[i] > otsu ? 1 : 0) : gray[i] < otsu ? 1 : 0;
  }

  // 3. Proyección horizontal para detectar líneas horizontales continuas
  onProgress?.(18, 'Detectando las 6 líneas de TAB...');
  const rowDensity = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let count = 0;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) count += binary[rowOff + x];
    rowDensity[y] = count / w;
  }

  // Fusionar filas contiguas que forman una misma línea (grosor 1–3px)
  const lineCenters: number[] = [];
  let y = 0;
  while (y < h) {
    if (rowDensity[y] >= 0.34) {
      const runStart = y;
      while (y + 1 < h && rowDensity[y + 1] >= 0.3) y++;
      const runEnd = y;
      if (runEnd - runStart <= 5) {
        lineCenters.push(Math.round((runStart + runEnd) / 2));
      }
    }
    y++;
  }

  let staffGroups = extractSixStringTabStaves(lineCenters);

  if (staffGroups.length === 0) {
    warnings.push(
      'No se distinguieron las 6 líneas de TAB con claridad; intenta recortar más cerca de las 6 cuerdas.',
    );
    const topY = Math.round(h * 0.22);
    const spacing = Math.max(10, Math.round((h * 0.58) / 5));
    staffGroups = [[0, 1, 2, 3, 4, 5].map((i) => Math.min(h - 2, topY + i * spacing))];
  }

  // 4. Recolectar todos los candidatos a número antes de invocar OCR
  interface CandidateBlob {
    measureIdx: number;
    staffIdx: number;
    segIdx: number;
    stringNumber: GuitarStringNumber;
    bx0: number;
    bx1: number;
    minY: number;
    maxY: number;
    quantizedBeat: number;
    isLikelyTwoDigit: boolean;
  }

  const allBarlinesX: number[] = [];
  const candidates: CandidateBlob[] = [];
  const measureMeta: Array<{ id: string; index: number }> = [];

  // Mapa binario sin las líneas de cuerda (limpieza quirúrgica)
  const digitsOnly = new Uint8Array(binary);

  staffGroups.forEach((lines, staffIdx) => {
    const topLine = lines[0];
    const bottomLine = lines[5];
    const staffHeight = Math.max(12, bottomLine - topLine);
    const lineSpacing = staffHeight / 5;

    // Borrado quirúrgico de las 6 líneas de cuerda preservando trazos de dígitos
    for (const ly of lines) {
      for (let x = 0; x < w; x++) {
        // ¿Hay tinta vertical arriba o abajo de la línea?
        let supportAbove = false;
        let supportBelow = false;
        for (let dy = 2; dy <= 4; dy++) {
          if (ly - dy >= 0 && binary[(ly - dy) * w + x]) supportAbove = true;
          if (ly + dy < h && binary[(ly + dy) * w + x]) supportBelow = true;
        }
        if (!supportAbove && !supportBelow) {
          for (let dy = -1; dy <= 1; dy++) {
            const yy = ly + dy;
            if (yy >= 0 && yy < h) digitsOnly[yy * w + x] = 0;
          }
        }
      }
    }

    // Detección de TODAS las barras verticales (incluyendo bordes izquierdo y derecho)
    const barlines: number[] = [];
    for (let x = 0; x < w; x++) {
      let verticalInk = 0;
      for (let yy = topLine; yy <= bottomLine; yy++) {
        if (binary[yy * w + x]) verticalInk++;
      }
      if (verticalInk / (staffHeight + 1) >= 0.76) {
        if (barlines.length === 0 || x - barlines[barlines.length - 1] > Math.max(16, w * 0.04)) {
          barlines.push(x);
        }
        // Borrar la barra vertical de digitsOnly (±2px) para que jamás se confunda con una columna de "1"
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          for (let yy = Math.max(0, topLine - 4); yy <= Math.min(h - 1, bottomLine + 4); yy++) {
            digitsOnly[yy * w + xx] = 0;
          }
        }
      }
    }

    const segments: Array<[number, number]> = [];
    const usableBars = barlines.filter((x) => x > w * 0.025 && x < w * 0.975);
    const minSegWidth = Math.max(24, w * 0.055);

    if (usableBars.length >= 1) {
      // Incluir compás inicial a la izquierda de la primera barra si hay contenido/espacio
      if (usableBars[0] > minSegWidth) {
        segments.push([0, usableBars[0]]);
      }
      // Compases intermedios entre barras
      for (let b = 0; b < usableBars.length - 1; b++) {
        if (usableBars[b + 1] - usableBars[b] > minSegWidth) {
          segments.push([usableBars[b], usableBars[b + 1]]);
        }
      }
      // Incluir compás final a la derecha de la última barra si hay espacio
      const lastBar = usableBars[usableBars.length - 1];
      if (w - 1 - lastBar > minSegWidth) {
        segments.push([lastBar, w - 1]);
      }
    } else {
      const left = Math.round(w * 0.02);
      const right = Math.round(w * 0.98);
      const mid = Math.round((left + right) / 2);
      segments.push([left, mid], [mid, right]);
    }

    usableBars.forEach((bx) => allBarlinesX.push(bx));

    segments.forEach(([segStart, segEnd], segIdx) => {
      const localMeasureIdx = measureMeta.length;
      const globalMeasureIdx = startMeasureIndex + localMeasureIdx;
      measureMeta.push({
        id: `scan-m-${item.id}-${globalMeasureIdx}`,
        index: globalMeasureIdx,
      });

      const padX = 3;
      const innerStart = segStart + padX;
      const innerEnd = Math.max(innerStart + 10, segEnd - padX);
      const innerSpan = innerEnd - innerStart;
      const halfBand = Math.max(4, Math.round(lineSpacing * 0.42));

      for (let sIdx = 0; sIdx < 6; sIdx++) {
        const stringNumber = (sIdx + 1) as GuitarStringNumber;
        const centerY = lines[sIdx];
        const yTop = Math.max(0, centerY - halfBand);
        const yBot = Math.min(h - 1, centerY + halfBand);

        let inBlob = false;
        let blobStart = 0;
        const blobs: Array<[number, number]> = [];

        for (let x = innerStart; x <= innerEnd; x++) {
          let colInk = 0;
          for (let yy = yTop; yy <= yBot; yy++) {
            colInk += digitsOnly[yy * w + x];
          }
          if (colInk >= 2) {
            if (!inBlob) {
              inBlob = true;
              blobStart = x;
            }
          } else if (inBlob) {
            // Aceptar blobs desde 1px de ancho para no descartar el dígito "1" en fuentes condensadas
            if (x - blobStart >= 1) blobs.push([blobStart, x - 1]);
            inBlob = false;
          }
        }
        if (inBlob && innerEnd - blobStart >= 1) {
          blobs.push([blobStart, innerEnd]);
        }

        // Fusionar dígitos contiguos de números de 2 cifras (ej. 10, 12, 13, 15, 17)
        const merged: Array<[number, number]> = [];
        for (const [b0, b1] of blobs) {
          const prev = merged[merged.length - 1];
          if (
            prev &&
            b0 - prev[1] <= Math.max(5, Math.round(lineSpacing * 0.42)) &&
            b1 - prev[0] <= lineSpacing * 1.9
          ) {
            prev[1] = b1;
          } else {
            merged.push([b0, b1]);
          }
        }

        for (const [bx0, bx1] of merged) {
          const bw = bx1 - bx0 + 1;
          if (bw > lineSpacing * 1.85) continue;

          let minY = yBot;
          let maxY = yTop;
          let inkCount = 0;
          for (let yy = yTop; yy <= yBot; yy++) {
            for (let x = bx0; x <= bx1; x++) {
              if (digitsOnly[yy * w + x]) {
                inkCount++;
                if (yy < minY) minY = yy;
                if (yy > maxY) maxY = yy;
              }
            }
          }
          const actualH = maxY - minY + 1;
          // Exigir altura de dígito real (>= 48% del espacio entre cuerdas) para ignorar puntos sueltos o ruido
          if (actualH < Math.max(6, lineSpacing * 0.48) || inkCount < 6) continue;

          // Excluir marcas sueltas de paréntesis o ruido pegado a las barras
          const centerX = (bx0 + bx1) / 2;
          const ratio = Math.max(0, Math.min(0.99, (centerX - innerStart) / innerSpan));
          const stepsPerMeasure = timeSignature.beats * 2;
          const quantizedBeat = Math.floor(ratio * stepsPerMeasure) / 2;

          candidates.push({
            measureIdx: localMeasureIdx,
            staffIdx,
            segIdx,
            stringNumber,
            bx0,
            bx1,
            minY,
            maxY,
            quantizedBeat,
            isLikelyTwoDigit: bw > actualH * 0.78,
          });
        }
      }
    });
  });

  // 5. Reconocimiento OCR con Tesseract.js (upscale 3x + padding blanco + whitelist 0-9)
  onProgress?.(30, `Inicializando OCR (${candidates.length} notas)...`);
  const worker = candidates.length > 0 ? await getTesseractWorker() : null;
  const usedTesseract = Boolean(worker);

  const notesByMeasure: TabNote[][] = measureMeta.map(() => []);
  const noteBoxes: DetectedNoteBox[] = [];
  let uncertainCount = 0;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const bw = c.bx1 - c.bx0 + 1;
    const bh = c.maxY - c.minY + 1;

    if (i % 4 === 0 || i === candidates.length - 1) {
      const pct = 32 + Math.round(((i + 1) / Math.max(1, candidates.length)) * 64);
      onProgress?.(pct, `Reconociendo nota ${i + 1} de ${candidates.length}...`);
    }

    let detectedFret: number | null = null;
    let confidence = 0;

    if (worker) {
      try {
        // Recorte en escala de grises suave (~48px) con alto contraste y padding blanco
        const digitCanvas = buildSmoothGrayscaleDigitCanvas(
          gray,
          isDarkBg,
          w,
          h,
          c.bx0,
          c.minY,
          bw,
          bh,
        );
        const { data: ocr } = await worker.recognize(digitCanvas);
        const digits = (ocr.text ?? '').replace(/[^0-9]/g, '');
        const conf = (ocr.confidence ?? 0) / 100;
        if (digits.length > 0) {
          const parsed = Number.parseInt(digits.slice(0, 2), 10);
          if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 24 && conf >= 0.22) {
            detectedFret = parsed;
            confidence = conf;
          }
        }
      } catch {
        // Si un recorte falla en Tesseract, pasamos al fallback multi-fuente
      }
    }

    // Fallback multi-fuente si Tesseract no devolvió dígito o no estuvo disponible
    if (detectedFret === null) {
      if (c.isLikelyTwoDigit) {
        const midX = Math.floor((c.bx0 + c.bx1) / 2);
        const l = classifySingleDigitFallback(digitsOnly, w, c.bx0, c.minY, midX - c.bx0 + 1, bh);
        const r = classifySingleDigitFallback(digitsOnly, w, midX + 1, c.minY, c.bx1 - midX, bh);
        const avg = (l.confidence + r.confidence) / 2;
        const val = l.digit * 10 + r.digit;
        if (avg >= 0.52 && val >= 10 && val <= 24) {
          detectedFret = val;
          confidence = avg;
        }
      } else {
        const res = classifySingleDigitFallback(digitsOnly, w, c.bx0, c.minY, bw, bh);
        if (res.confidence >= 0.52) {
          detectedFret = res.digit;
          confidence = res.confidence;
        }
      }
    }

    const uncertain = detectedFret === null;
    if (uncertain) uncertainCount++;

    let noteName = '?';
    let octave: number | null = null;
    if (detectedFret !== null) {
      const info = positionToNote(c.stringNumber, detectedFret, tuning);
      noteName = info.noteName;
      octave = info.octave;
    }

    const targetList = notesByMeasure[c.measureIdx];
    let assignedBeat = c.quantizedBeat;
    const maxBeat = timeSignature.beats - 0.5;
    // Si dos notas rápidas en la misma cuerda caen en el mismo slot (ej. "3-3"), mover al siguiente slot libre
    while (
      assignedBeat <= maxBeat + 0.01 &&
      targetList.some(
        (n) => n.string === c.stringNumber && Math.abs(n.beat - assignedBeat) < 0.12,
      )
    ) {
      assignedBeat += 0.5;
    }

    if (assignedBeat <= maxBeat + 0.01) {
      targetList.push({
        id: `scan-${item.id}-${c.staffIdx}-${c.segIdx}-s${c.stringNumber}-${c.bx0}`,
        string: c.stringNumber,
        fret: detectedFret,
        beat: assignedBeat,
        duration: 0.5,
        noteName,
        octave,
        uncertain,
      });
    }

    noteBoxes.push({
      x: c.bx0,
      y: c.minY,
      w: bw,
      h: bh,
      string: c.stringNumber,
      fret: detectedFret,
      confidence,
    });
  }

  const measures: TabMeasure[] = measureMeta.map((meta, idx) => ({
    id: meta.id,
    index: meta.index,
    notes: notesByMeasure[idx].sort((a, b) => a.beat - b.beat || a.string - b.string),
  }));

  if (candidates.length === 0) {
    warnings.push(
      'No se detectaron números en el recorte. Asegúrate de encuadrar únicamente las 6 líneas de la tablatura.',
    );
  }

  onProgress?.(100, 'Extracción completada');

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
    detectedNotesCount: candidates.length,
    warnings,
    usedTesseract,
  };
}

/**
 * Genera una captura de ejemplo estilo Songsterr en 3/4 con pentagrama arriba y 6 líneas de TAB abajo
 * para probar tanto el recorte tipo galería como el filtrado del pentagrama.
 */
export function generateSampleSongsterrImage(): ScannerImageItem {
  const canvas = document.createElement('canvas');
  canvas.width = 980;
  canvas.height = 310;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Cabecera de cifrado y compás
    ctx.fillStyle = '#1e293b';
    ctx.font = '700 18px Arial, sans-serif';
    ctx.fillText('Em', 110, 34);
    ctx.fillText('Am', 395, 34);
    ctx.fillText('B7', 680, 34);
    ctx.font = '600 13px Arial, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText('3/4  ·  ♩= 96', 24, 30);

    // Pentagrama superior de 5 líneas (el escáner lo ignora si queda dentro del recorte)
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    for (let s = 0; s < 5; s++) {
      const y = 52 + s * 11;
      ctx.beginPath();
      ctx.moveTo(64, y);
      ctx.lineTo(940, y);
      ctx.stroke();
    }

    // 6 líneas de TAB abajo
    const startY = 148;
    const spacing = 24;
    const leftX = 64;
    const rightX = 940;

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    for (let s = 0; s < 6; s++) {
      const y = startY + s * spacing;
      ctx.beginPath();
      ctx.moveTo(leftX, y);
      ctx.lineTo(rightX, y);
      ctx.stroke();
    }

    const bars = [leftX, 356, 648, rightX];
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
      const boxW = label.length > 1 ? 24 : 15;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - boxW / 2, y - 10, boxW, 20);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 17px Arial, Helvetica, sans-serif';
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
    crop: { top: 0.4, bottom: 0.94, left: 0.04, right: 0.98 },
  };
}
