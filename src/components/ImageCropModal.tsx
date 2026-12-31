import { useEffect, useRef, useState } from 'react';
import { Check, X, Crop } from 'lucide-react';
import type { CropRegion } from '../engine/tabScanner';

interface ImageCropModalProps {
  imageUrl: string;
  imageName: string;
  initialCrop: CropRegion;
  onConfirm: (crop: CropRegion) => void;
  onCancel: () => void;
}

type DragHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_SPAN = 0.08;

export function ImageCropModal({
  imageUrl,
  imageName,
  initialCrop,
  onConfirm,
  onCancel,
}: ImageCropModalProps) {
  const [crop, setCrop] = useState<CropRegion>(initialCrop);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    startCrop: CropRegion;
  } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') onConfirm(crop);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [crop, onCancel, onConfirm]);

  const startDrag = (handle: DragHandle, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;

    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;
    const s = drag.startCrop;
    let { top, bottom, left, right } = s;

    if (drag.handle === 'move') {
      const w = s.right - s.left;
      const h = s.bottom - s.top;
      left = Math.max(0, Math.min(1 - w, s.left + dx));
      top = Math.max(0, Math.min(1 - h, s.top + dy));
      right = left + w;
      bottom = top + h;
    } else {
      if (drag.handle.includes('n')) {
        top = Math.max(0, Math.min(s.bottom - MIN_SPAN, s.top + dy));
      }
      if (drag.handle.includes('s')) {
        bottom = Math.min(1, Math.max(s.top + MIN_SPAN, s.bottom + dy));
      }
      if (drag.handle.includes('w')) {
        left = Math.max(0, Math.min(s.right - MIN_SPAN, s.left + dx));
      }
      if (drag.handle.includes('e')) {
        right = Math.min(1, Math.max(s.left + MIN_SPAN, s.right + dx));
      }
    }

    setCrop({ top, bottom, left, right });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div
      className="crop-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Recortar captura de tablatura"
    >
      <div className="crop-modal-shell">
        <div className="crop-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Crop size={17} />
            <strong>Recortar captura</strong>
            <span className="crop-modal-hint">
              Arrastra esquinas o bordes para encuadrar las 6 líneas de TAB ({imageName})
            </span>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onCancel}
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="crop-modal-body">
          <div
            ref={stageRef}
            className="crop-stage"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <img
              src={imageUrl}
              alt={imageName}
              className="crop-stage-img"
              draggable={false}
            />

            {/* Máscaras oscuras fuera de la selección */}
            <div className="crop-shade" style={{ top: 0, left: 0, right: 0, height: `${crop.top * 100}%` }} />
            <div className="crop-shade" style={{ bottom: 0, left: 0, right: 0, height: `${(1 - crop.bottom) * 100}%` }} />
            <div
              className="crop-shade"
              style={{
                top: `${crop.top * 100}%`,
                bottom: `${(1 - crop.bottom) * 100}%`,
                left: 0,
                width: `${crop.left * 100}%`,
              }}
            />
            <div
              className="crop-shade"
              style={{
                top: `${crop.top * 100}%`,
                bottom: `${(1 - crop.bottom) * 100}%`,
                right: 0,
                width: `${(1 - crop.right) * 100}%`,
              }}
            />

            {/* Caja de recorte arrastrable */}
            <div
              className="crop-box"
              style={{
                top: `${crop.top * 100}%`,
                left: `${crop.left * 100}%`,
                width: `${(crop.right - crop.left) * 100}%`,
                height: `${(crop.bottom - crop.top) * 100}%`,
              }}
              onPointerDown={(e) => startDrag('move', e)}
            >
              {/* Guías sutiles */}
              <div className="crop-grid-v" style={{ left: '33.33%' }} />
              <div className="crop-grid-v" style={{ left: '66.66%' }} />
              <div className="crop-grid-h" style={{ top: '50%' }} />

              {/* 4 Esquinas */}
              <span className="crop-handle corner nw" onPointerDown={(e) => startDrag('nw', e)} />
              <span className="crop-handle corner ne" onPointerDown={(e) => startDrag('ne', e)} />
              <span className="crop-handle corner sw" onPointerDown={(e) => startDrag('sw', e)} />
              <span className="crop-handle corner se" onPointerDown={(e) => startDrag('se', e)} />

              {/* 4 Bordes */}
              <span className="crop-handle edge n" onPointerDown={(e) => startDrag('n', e)} />
              <span className="crop-handle edge s" onPointerDown={(e) => startDrag('s', e)} />
              <span className="crop-handle edge w" onPointerDown={(e) => startDrag('w', e)} />
              <span className="crop-handle edge e" onPointerDown={(e) => startDrag('e', e)} />
            </div>
          </div>
        </div>

        <div className="crop-modal-footer">
          <button type="button" className="btn" onClick={onCancel}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => onConfirm(crop)}
          >
            <Check size={17} />
            OK / Recortar
          </button>
        </div>
      </div>
    </div>
  );
}
