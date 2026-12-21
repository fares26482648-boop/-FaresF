import React from 'react';
import { X } from 'lucide-react';

/**
 * صور الخلفيات المتاحة (كلها موجودة أصلاً داخل public/).
 * لو عايز تضيف صورة جديدة: حطها في public/art/ وأضفها هنا.
 */
export type ArtKey = 'pyramids' | 'nile' | 'dunes' | 'sky' | 'palm' | 'withdraw' | 'cover';

const ART_FILES: Record<ArtKey, string> = {
  pyramids: 'art/pyramids.jpg',
  nile: 'art/nile.jpg',
  dunes: 'art/bb-dunes.jpg',
  sky: 'sky/day.jpg',
  palm: 'art/date-palm.webp',
  withdraw: 'art/withdraw-bg.svg',
  cover: 'art/cover.jpg',
};

export const ART_KEYS: ArtKey[] = ['pyramids', 'nile', 'dunes', 'sky', 'palm'];

/** يختار صورة بالترتيب الدائري — مفيد لكروت القوائم. */
export const artByIndex = (index: number): ArtKey => ART_KEYS[Math.abs(index) % ART_KEYS.length];

export const artUrl = (key: ArtKey): string => `${import.meta.env.BASE_URL}${ART_FILES[key]}`;

export const OVERLAY_PAGE =
  'linear-gradient(180deg, rgba(4,10,18,0.55) 0%, rgba(4,10,18,0.78) 55%, rgba(4,10,18,0.93) 100%)';
export const OVERLAY_CARD =
  'linear-gradient(180deg, rgba(4,10,18,0.10) 0%, rgba(4,10,18,0.55) 55%, rgba(4,10,18,0.92) 100%)';

/** خلفية معرض (ستوديو) لكروت السيارات — الصورة الحقيقية للسيارة بتتحط فوقها. */
export const SHOWROOM_BG =
  'radial-gradient(ellipse at 50% 40%, rgba(56,189,248,0.30) 0%, rgba(14,40,66,0.88) 48%, rgba(4,10,18,0.98) 100%)';

/** خلفية صورة + طبقة تعتيم لتبقى الكتابة واضحة. */
export const artBackground = (key: ArtKey, overlay: string = OVERLAY_PAGE): React.CSSProperties => ({
  backgroundImage: `${overlay}, url("${artUrl(key)}")`,
  backgroundSize: 'cover',
  backgroundPosition: 'center',
  backgroundRepeat: 'no-repeat',
});

interface FullScreenShellProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  art: ArtKey;
  onClose: () => void;
  closeDisabled?: boolean;
  closeLabel?: string;
  /** عناصر إضافية بجانب زر الإغلاق (فلاتر، تبويبات، رصيد...). */
  headerExtra?: React.ReactNode;
  zIndex?: number;
  ariaLabel?: string;
  children: React.ReactNode;
}

/**
 * غلاف شاشة كاملة بخلفية صورة: هيدر ثابت + محتوى قابل للتمرير.
 * أي خانة في اللعبة بتتفتح بيه بتاخد الشاشة بالكامل.
 */
export const FullScreenShell: React.FC<FullScreenShellProps> = ({
  title,
  subtitle,
  icon,
  art,
  onClose,
  closeDisabled = false,
  closeLabel = 'إغلاق',
  headerExtra,
  zIndex = 50,
  ariaLabel,
  children,
}) => (
  <div
    data-lobby-interactive
    className="fixed inset-0 flex flex-col fs-in"
    style={{ ...artBackground(art), zIndex }}
    dir="rtl"
    role="dialog"
    aria-modal="true"
    aria-label={ariaLabel || title}
  >
    <header className="ui-compact shrink-0 flex items-center justify-between gap-3 px-3 py-2.5 sm:px-6 sm:py-4 bg-black/35 backdrop-blur-md border-b border-white/15">
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
        {icon && (
          <span className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0 shadow-lg">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-sm sm:text-xl font-black text-white truncate drop-shadow">{title}</h2>
          {subtitle && <p className="text-[10px] sm:text-xs text-slate-200/85 truncate">{subtitle}</p>}
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {headerExtra}
        <button
          type="button"
          onClick={onClose}
          disabled={closeDisabled}
          className="h-9 sm:h-10 px-2.5 sm:px-4 rounded-xl border border-white/25 bg-white/10 hover:bg-rose-500/70 flex items-center justify-center gap-1.5 text-white text-xs font-bold disabled:opacity-50 cursor-pointer transition-colors"
          aria-label={closeLabel}
        >
          <X className="w-4 h-4" />
          <span className="hidden sm:inline">{closeLabel}</span>
        </button>
      </div>
    </header>

    <div className="flex-1 min-h-0 overflow-y-auto fs-scroll p-3 sm:p-6" style={{ touchAction: 'pan-y' }}>
      <div className="ui-compact">{children}</div>
    </div>
  </div>
);
