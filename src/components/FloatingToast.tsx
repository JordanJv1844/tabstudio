import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';

export interface ToastMessage {
  id: number;
  type: 'ok' | 'err' | 'info';
  text: string;
}

interface FloatingToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
  durationMs?: number;
}

export function FloatingToast({
  toast,
  onDismiss,
  durationMs = 3400,
}: FloatingToastProps) {
  const [dragX, setDragX] = useState(0);
  const startXRef = useRef<number | null>(null);

  useEffect(() => {
    setDragX(0);
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [toast, durationMs, onDismiss]);

  if (!toast) return null;

  const handlePointerDown = (e: React.PointerEvent) => {
    startXRef.current = e.clientX;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (startXRef.current === null) return;
    setDragX(e.clientX - startXRef.current);
  };

  const handlePointerUp = () => {
    if (Math.abs(dragX) > 65) {
      onDismiss();
    } else {
      setDragX(0);
    }
    startXRef.current = null;
  };

  const opacity = Math.max(0.2, 1 - Math.abs(dragX) / 160);

  return (
    <div
      className={`floating-toast ${toast.type}`}
      role="status"
      style={{
        transform: `translateX(${dragX}px)`,
        opacity,
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={onDismiss}
      title="Desliza o toca para cerrar"
    >
      {toast.type === 'ok' ? (
        <CheckCircle2 size={16} />
      ) : toast.type === 'err' ? (
        <AlertCircle size={16} />
      ) : (
        <Info size={16} />
      )}
      <span>{toast.text}</span>
    </div>
  );
}
