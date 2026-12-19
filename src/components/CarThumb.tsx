import React, { useEffect, useRef, useState } from 'react';
import { Car } from 'lucide-react';
import { getCarThumbnail } from '../game/carThumbnails';
import type { CarSpec } from '../game/types';

interface CarThumbProps {
  spec: CarSpec;
  colorHex: string;
  className?: string;
}

/** صورة السيارة الحقيقية (من موديل الـ3D) — بتتجهّز لما الكارت يظهر على الشاشة. */
export const CarThumb: React.FC<CarThumbProps> = ({ spec, colorHex, className }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void getCarThumbnail(spec, colorHex).then((url) => {
      if (cancelled) return;
      if (url) {
        setSrc(url);
        setFailed(false);
      } else {
        setFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [visible, spec, colorHex]);

  return (
    <div ref={hostRef} className={className ?? 'relative w-full h-full'} aria-hidden="true">
      {src ? (
        <img
          src={src}
          alt=""
          draggable={false}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none drop-shadow-[0_10px_16px_rgba(0,0,0,0.55)]"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-slate-300/60">
          <Car className={`w-8 h-8 ${failed ? '' : 'animate-pulse'}`} />
        </div>
      )}
    </div>
  );
};
