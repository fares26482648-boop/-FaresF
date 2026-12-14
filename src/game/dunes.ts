/**
 * كثبان رملية ثلاثية الأبعاد: حقول محددة في الصحراء الغربية.
 * نفس دالة الارتفاع تستخدمها الرسومات والفيزياء، فالعربية تمشي فوق ما تراه بالضبط.
 */
export interface DuneFieldDef {
  id: string;
  nameAr: string;
  x: number;
  z: number;
  radius: number;
  /** أقصى ارتفاع للكثيب بالمتر */
  height: number;
  /** نقطة الانتقال من الخريطة */
  spawn: { x: number; z: number; heading: number };
}

export const DUNE_FIELDS: DuneFieldDef[] = [
  { id: 'dunes_great_sand_sea', nameAr: 'كثبان بحر الرمال العظيم', x: -3300, z: -900, radius: 600, height: 21, spawn: { x: -3390, z: -900, heading: Math.PI / 2 } },
  { id: 'dunes_farafra', nameAr: 'كثبان الفرافرة', x: -2450, z: 800, radius: 550, height: 17, spawn: { x: -2450, z: 800, heading: Math.PI / 2 } },
  { id: 'dunes_october', nameAr: 'كثبان صحراء أكتوبر', x: -2300, z: -1150, radius: 430, height: 15, spawn: { x: -2300, z: -1150, heading: Math.PI / 2 } },
];

const WAVELENGTH = 126;
/** نسبة الوش الخفيف (المواجه للريح) من طول الموجة */
const WINDWARD = 0.72;
const WIND_X = -0.94;
const WIND_Z = 0.34;

export function getDuneFieldAt(x: number, z: number): DuneFieldDef | null {
  for (let i = 0; i < DUNE_FIELDS.length; i++) {
    const f = DUNE_FIELDS[i];
    const dx = x - f.x;
    const dz = z - f.z;
    if (dx * dx + dz * dz < f.radius * f.radius) return f;
  }
  return null;
}

function smooth01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/** وزن الحقل: 1 في القلب ويتلاشى تدريجياً عند الأطراف */
export function getDuneMask(f: DuneFieldDef, x: number, z: number): number {
  return smooth01((f.radius - Math.hypot(x - f.x, z - f.z)) / (f.radius * 0.3));
}

/** شكل الكثيب: صعود ناعم على جانب الريح حتى قمة حادة ثم منحدر انزلاق حاد. القيمة بين 0 و 1 */
export function getDuneProfile(x: number, z: number): number {
  const across = x * -WIND_Z + z * WIND_X;
  const along =
    x * WIND_X +
    z * WIND_Z +
    Math.sin(across * 0.012) * 38 +
    Math.sin(across * 0.031 + 1.7) * 16 +
    Math.cos(across * 0.062) * 5.5;
  const waves = along / WAVELENGTH;
  const row = Math.floor(waves);
  const phase = waves - row;
  const shape =
    phase < WINDWARD
      ? Math.pow(phase / WINDWARD, 1.62)
      : Math.pow(1 - (phase - WINDWARD) / (1 - WINDWARD), 1.15);
  const crossRidge = 0.08 * Math.pow(Math.sin(across * 0.036 + row * 1.9) * 0.5 + 0.5, 2.0);
  const amp = 0.66 + 0.34 * Math.sin(across * 0.019 + row * 2.4);
  return Math.min(1, shape * amp + crossRidge * (0.35 + shape * 0.65));
}
