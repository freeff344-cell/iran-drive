/**
 * Vehicle catalogue: 10 Iranian + 11 international machines.
 * Every vehicle is unlocked from the start and every upgrade is free.
 * All models are original procedural geometry built at runtime (no licensed assets).
 */

export type VehicleClass =
  | "hatch"
  | "sedan"
  | "sport"
  | "super"
  | "muscle"
  | "suv"
  | "pickup";

export interface VehicleSpec {
  id: string;
  name: string;
  nameFa: string;
  brand: string;
  country: "iran" | "intl";
  klass: VehicleClass;
  tagline: string;
  taglineFa: string;
  /** physics */
  mass: number; // kg
  power: number; // hp (display + torque scaling)
  topSpeed: number; // km/h
  accel: number; // m/s^2 at low speed
  brake: number; // m/s^2
  grip: number; // lateral grip coefficient
  drift: number; // 0..1 rear slide tendency
  offroad: number; // 0..1 loose surface capability
  steer: number; // max steering angle (deg)
  gears: number;
  idleRpm: number;
  redlineRpm: number;
  /** dimensions (m) */
  len: number;
  wid: number;
  hei: number;
  wheelbase: number;
  track: number;
  wheelR: number;
  clearance: number;
  /** audio */
  soundFreq: number;
  soundGrowl: number;
  /** visuals */
  color: string;
  accent?: string;
  cabin: [number, number]; // green house start / end as fraction of length (rear, front)
  beltline: number; // body shoulder height as fraction of hei
  roofWidth: number; // fraction of width at roof
  noseDrop: number; // how much the nose drops (fraction of hei)
  tailRise: number;
  bed?: boolean;
}

const V = (s: VehicleSpec): VehicleSpec => s;

export const VEHICLES: VehicleSpec[] = [
  // ---------------------------------------------------------------- Iranian
  V({
    id: "peugeot_206",
    name: "Peugeot 206",
    nameFa: "پژو ۲۰۶",
    brand: "Peugeot Iran",
    country: "iran",
    klass: "hatch",
    tagline: "The nation's favourite hatchback. Light, chuckable, endlessly tuneable.",
    taglineFa: "هاچ‌بک محبوب خیابان‌های ایران؛ سبک، چابک و همیشه آماده دریفت.",
    mass: 1050, power: 110, topSpeed: 190, accel: 5.6, brake: 8.6, grip: 1.34,
    drift: 0.52, offroad: 0.42, steer: 34, gears: 5, idleRpm: 850, redlineRpm: 6600,
    len: 3.83, wid: 1.66, hei: 1.43, wheelbase: 2.44, track: 1.44, wheelR: 0.31, clearance: 0.16,
    soundFreq: 92, soundGrowl: 0.42, color: "#c9d3dc", cabin: [-0.46, 0.08], beltline: 0.62,
    roofWidth: 0.78, noseDrop: 0.2, tailRise: 0.02,
  }),
  V({
    id: "peugeot_207",
    name: "Peugeot 207",
    nameFa: "پژو ۲۰۷",
    brand: "Peugeot Iran",
    country: "iran",
    klass: "hatch",
    tagline: "Sharper face, stiffer springs, quicker steering than the 206.",
    taglineFa: "چهره تیزتر و فرمان دقیق‌تر؛ نسخه پخته‌تر ۲۰۶.",
    mass: 1120, power: 120, topSpeed: 197, accel: 5.9, brake: 8.8, grip: 1.38,
    drift: 0.48, offroad: 0.42, steer: 34, gears: 5, idleRpm: 850, redlineRpm: 6700,
    len: 4.04, wid: 1.75, hei: 1.47, wheelbase: 2.54, track: 1.5, wheelR: 0.32, clearance: 0.16,
    soundFreq: 94, soundGrowl: 0.44, color: "#9fb4c7", cabin: [-0.44, 0.08], beltline: 0.63,
    roofWidth: 0.78, noseDrop: 0.21, tailRise: 0.02,
  }),
  V({
    id: "peugeot_pars",
    name: "Peugeot Pars",
    nameFa: "پژو پارس",
    brand: "Peugeot Iran",
    country: "iran",
    klass: "sedan",
    tagline: "Comfortable boulevard cruiser with a surprisingly torquey top end.",
    taglineFa: "سدان راحت خیابان‌های شهر با کشش خوب در دورهای بالا.",
    mass: 1240, power: 105, topSpeed: 188, accel: 5.2, brake: 8.3, grip: 1.26,
    drift: 0.42, offroad: 0.4, steer: 32, gears: 5, idleRpm: 800, redlineRpm: 6200,
    len: 4.34, wid: 1.7, hei: 1.44, wheelbase: 2.62, track: 1.46, wheelR: 0.32, clearance: 0.17,
    soundFreq: 86, soundGrowl: 0.38, color: "#e6e2d8", cabin: [-0.3, 0.12], beltline: 0.63,
    roofWidth: 0.79, noseDrop: 0.18, tailRise: 0.04,
  }),
  V({
    id: "samand",
    name: "Samand",
    nameFa: "سمند",
    brand: "Iran Khodro",
    country: "iran",
    klass: "sedan",
    tagline: "Heavy, planted and proud. A drifting tank once the rear lets go.",
    taglineFa: "سنگین و باوقار؛ وقتی عقب رها شود تبدیل به تانک دریفت می‌شود.",
    mass: 1260, power: 100, topSpeed: 183, accel: 5.0, brake: 8.2, grip: 1.24,
    drift: 0.46, offroad: 0.44, steer: 31, gears: 5, idleRpm: 800, redlineRpm: 6000,
    len: 4.5, wid: 1.72, hei: 1.46, wheelbase: 2.67, track: 1.48, wheelR: 0.32, clearance: 0.18,
    soundFreq: 84, soundGrowl: 0.4, color: "#8f9aa6", cabin: [-0.3, 0.12], beltline: 0.64,
    roofWidth: 0.8, noseDrop: 0.17, tailRise: 0.04,
  }),
  V({
    id: "dena_plus",
    name: "Dena Plus",
    nameFa: "دنا پلاس",
    brand: "Iran Khodro",
    country: "iran",
    klass: "sedan",
    tagline: "Turbocharged family sedan — the quickest Iranian car in the garage.",
    taglineFa: "سدان توربوشارژ خانواده؛ سریع‌ترین خودروی ایرانی گاراژ.",
    mass: 1290, power: 150, topSpeed: 210, accel: 6.4, brake: 9.0, grip: 1.36,
    drift: 0.4, offroad: 0.4, steer: 32, gears: 6, idleRpm: 820, redlineRpm: 6500,
    len: 4.53, wid: 1.72, hei: 1.46, wheelbase: 2.65, track: 1.48, wheelR: 0.33, clearance: 0.16,
    soundFreq: 96, soundGrowl: 0.46, color: "#2e3a4a", cabin: [-0.28, 0.13], beltline: 0.63,
    roofWidth: 0.8, noseDrop: 0.19, tailRise: 0.03,
  }),
  V({
    id: "pride",
    name: "Pride Saba",
    nameFa: "پراید صبا",
    brand: "SAIPA",
    country: "iran",
    klass: "hatch",
    tagline: "Barely a tonne of pure mischief. The ultimate budget drift machine.",
    taglineFa: "کمتر از یک تن شیطنت خالص؛ ماشین دریفت با بودجه کم.",
    mass: 890, power: 72, topSpeed: 165, accel: 4.9, brake: 7.8, grip: 1.2,
    drift: 0.66, offroad: 0.5, steer: 35, gears: 5, idleRpm: 900, redlineRpm: 5800,
    len: 3.99, wid: 1.6, hei: 1.45, wheelbase: 2.44, track: 1.4, wheelR: 0.29, clearance: 0.18,
    soundFreq: 78, soundGrowl: 0.34, color: "#f0f2f5", cabin: [-0.44, 0.06], beltline: 0.62,
    roofWidth: 0.79, noseDrop: 0.18, tailRise: 0.02,
  }),
  V({
    id: "tiba",
    name: "Tiba",
    nameFa: "تیبا",
    brand: "SAIPA",
    country: "iran",
    klass: "hatch",
    tagline: "Short wheelbase, eager turn-in, perfect for tight alley escapes.",
    taglineFa: "فاصله محوری کوتاه و ورود به پیچ سریع؛ عالی برای فرار در کوچه‌های تنگ.",
    mass: 940, power: 84, topSpeed: 172, accel: 5.2, brake: 8.0, grip: 1.26,
    drift: 0.58, offroad: 0.48, steer: 35, gears: 5, idleRpm: 880, redlineRpm: 6000,
    len: 3.93, wid: 1.64, hei: 1.48, wheelbase: 2.41, track: 1.42, wheelR: 0.3, clearance: 0.17,
    soundFreq: 82, soundGrowl: 0.36, color: "#b7c2cc", cabin: [-0.42, 0.08], beltline: 0.63,
    roofWidth: 0.79, noseDrop: 0.19, tailRise: 0.02,
  }),
  V({
    id: "shahin",
    name: "Shahin",
    nameFa: "شاهین",
    brand: "SAIPA",
    country: "iran",
    klass: "sedan",
    tagline: "Modern Iranian sedan with a composed, safe high-speed ride.",
    taglineFa: "سدان مدرن ایرانی با سواری آرام و پایدار در سرعت بالا.",
    mass: 1320, power: 145, topSpeed: 205, accel: 6.1, brake: 9.1, grip: 1.4,
    drift: 0.36, offroad: 0.38, steer: 33, gears: 6, idleRpm: 820, redlineRpm: 6500,
    len: 4.66, wid: 1.81, hei: 1.48, wheelbase: 2.7, track: 1.55, wheelR: 0.34, clearance: 0.16,
    soundFreq: 94, soundGrowl: 0.4, color: "#e9edf1", cabin: [-0.26, 0.14], beltline: 0.62,
    roofWidth: 0.8, noseDrop: 0.2, tailRise: 0.03,
  }),
  V({
    id: "soren",
    name: "Samand Soren Plus",
    nameFa: "سمند سورن پلاس",
    brand: "Iran Khodro",
    country: "iran",
    klass: "sedan",
    tagline: "Wide track, big brakes and a real 2.0 litre heart.",
    taglineFa: "فاصله چرخ‌های عریض، ترمزهای بزرگ و قلب واقعی دو لیتری.",
    mass: 1310, power: 155, topSpeed: 214, accel: 6.6, brake: 9.4, grip: 1.44,
    drift: 0.44, offroad: 0.4, steer: 33, gears: 6, idleRpm: 830, redlineRpm: 6600,
    len: 4.56, wid: 1.78, hei: 1.45, wheelbase: 2.67, track: 1.54, wheelR: 0.34, clearance: 0.15,
    soundFreq: 98, soundGrowl: 0.45, color: "#1f2a37", cabin: [-0.28, 0.13], beltline: 0.62,
    roofWidth: 0.8, noseDrop: 0.21, tailRise: 0.04,
  }),
  V({
    id: "nissan_junior",
    name: "Nissan Junior (Zamyad)",
    nameFa: "نیسان جونیور (زامیاد)",
    brand: "Zamyad",
    country: "iran",
    klass: "pickup",
    tagline: "The working legend. Slow, unstoppable, at home in the countryside.",
    taglineFa: "افسانه کار و بار؛ کند اما نستنی، در جاده‌های خاکی بی‌رقیب.",
    mass: 1580, power: 85, topSpeed: 155, accel: 4.4, brake: 7.6, grip: 1.2,
    drift: 0.5, offroad: 0.82, steer: 31, gears: 5, idleRpm: 760, redlineRpm: 5200,
    len: 4.7, wid: 1.72, hei: 1.78, wheelbase: 2.82, track: 1.44, wheelR: 0.36, clearance: 0.26,
    soundFreq: 70, soundGrowl: 0.3, color: "#e8e4d5", cabin: [-0.12, 0.24], beltline: 0.66,
    roofWidth: 0.82, noseDrop: 0.12, tailRise: 0.0, bed: true,
  }),

  // ----------------------------------------------------------- International
  V({
    id: "bmw_m3",
    name: "BMW M3",
    nameFa: "بی‌ام‌و M3",
    brand: "BMW",
    country: "intl",
    klass: "sedan",
    tagline: "Rear-drive balance, razor turn-in, an inline six that sings.",
    taglineFa: "تعادل دیفرانسیل عقب، ورود به پیچ تیز و صدای شش‌سیلندر.",
    mass: 1490, power: 430, topSpeed: 268, accel: 9.0, brake: 11.2, grip: 1.62,
    drift: 0.62, offroad: 0.3, steer: 34, gears: 6, idleRpm: 800, redlineRpm: 7500,
    len: 4.79, wid: 1.9, hei: 1.4, wheelbase: 2.85, track: 1.62, wheelR: 0.35, clearance: 0.12,
    soundFreq: 112, soundGrowl: 0.55, color: "#1d4ed8", cabin: [-0.26, 0.14], beltline: 0.61,
    roofWidth: 0.78, noseDrop: 0.18, tailRise: 0.03,
  }),
  V({
    id: "mercedes_c",
    name: "Mercedes-Benz C-Class",
    nameFa: "مرسدس بنز کلاس C",
    brand: "Mercedes-Benz",
    country: "intl",
    klass: "sedan",
    tagline: "Silky, silent and seriously quick in a straight line.",
    taglineFa: "نرم و بی‌صدا، اما در خط راست به‌شدت سریع.",
    mass: 1560, power: 385, topSpeed: 258, accel: 8.2, brake: 11.0, grip: 1.56,
    drift: 0.4, offroad: 0.3, steer: 32, gears: 7, idleRpm: 750, redlineRpm: 6800,
    len: 4.79, wid: 1.84, hei: 1.44, wheelbase: 2.86, track: 1.6, wheelR: 0.35, clearance: 0.13,
    soundFreq: 104, soundGrowl: 0.45, color: "#9aa3ad", cabin: [-0.28, 0.13], beltline: 0.62,
    roofWidth: 0.78, noseDrop: 0.18, tailRise: 0.03,
  }),
  V({
    id: "toyota_corolla",
    name: "Toyota Corolla",
    nameFa: "تویوتا کرولا",
    brand: "Toyota",
    country: "intl",
    klass: "sedan",
    tagline: "Bulletproof, frugal and surprisingly handy on a back road.",
    taglineFa: "نستنی، کم‌مصرف و در جاده‌های فرعی دست‌پاچه.",
    mass: 1330, power: 170, topSpeed: 220, accel: 6.6, brake: 9.6, grip: 1.42,
    drift: 0.38, offroad: 0.38, steer: 33, gears: 6, idleRpm: 780, redlineRpm: 6600,
    len: 4.63, wid: 1.8, hei: 1.44, wheelbase: 2.7, track: 1.55, wheelR: 0.34, clearance: 0.15,
    soundFreq: 96, soundGrowl: 0.38, color: "#dfe5ea", cabin: [-0.26, 0.14], beltline: 0.62,
    roofWidth: 0.8, noseDrop: 0.19, tailRise: 0.03,
  }),
  V({
    id: "nissan_patrol",
    name: "Nissan Patrol",
    nameFa: "نیسان پاترول",
    brand: "Nissan",
    country: "intl",
    klass: "suv",
    tagline: "King of the countryside. Rivers, hills and mud mean nothing.",
    taglineFa: "پادشاه طبیعت؛ رودخانه، تپه و گل هیچ کاری با آن ندارد.",
    mass: 2180, power: 300, topSpeed: 215, accel: 7.2, brake: 10.2, grip: 1.46,
    drift: 0.46, offroad: 0.95, steer: 30, gears: 6, idleRpm: 720, redlineRpm: 6000,
    len: 5.1, wid: 2.0, hei: 1.92, wheelbase: 3.07, track: 1.72, wheelR: 0.42, clearance: 0.3,
    soundFreq: 84, soundGrowl: 0.4, color: "#4b5a4a", cabin: [-0.44, 0.2], beltline: 0.66,
    roofWidth: 0.85, noseDrop: 0.13, tailRise: 0.02,
  }),
  V({
    id: "porsche_911",
    name: "Porsche 911 Turbo",
    nameFa: "پورشه ۹۱۱ توربو",
    brand: "Porsche",
    country: "intl",
    klass: "sport",
    tagline: "Traction monster. All-wheel drive, ballistic launches, flat-six wail.",
    taglineFa: "هیولای چسبندگی؛ چهارچرخ محرک، شتاب انفجاری و نعره فلت‌سیکس.",
    mass: 1640, power: 580, topSpeed: 318, accel: 11.6, brake: 12.6, grip: 1.86,
    drift: 0.42, offroad: 0.24, steer: 34, gears: 7, idleRpm: 860, redlineRpm: 7800,
    len: 4.52, wid: 1.9, hei: 1.3, wheelbase: 2.45, track: 1.64, wheelR: 0.36, clearance: 0.11,
    soundFreq: 124, soundGrowl: 0.6, color: "#f2c200", cabin: [-0.34, 0.06], beltline: 0.6,
    roofWidth: 0.74, noseDrop: 0.26, tailRise: 0.02,
  }),
  V({
    id: "porsche_cayenne",
    name: "Porsche Cayenne",
    nameFa: "پورشه کاین",
    brand: "Porsche",
    country: "intl",
    klass: "suv",
    tagline: "A supercar with a hiking licence. Tows the showroom everywhere.",
    taglineFa: "سوپراسپرت با گواهینامه کوهنوردی؛ همه‌جا سریع.",
    mass: 2110, power: 440, topSpeed: 265, accel: 9.0, brake: 11.4, grip: 1.62,
    drift: 0.36, offroad: 0.72, steer: 32, gears: 8, idleRpm: 780, redlineRpm: 7000,
    len: 4.93, wid: 1.99, hei: 1.7, wheelbase: 2.9, track: 1.7, wheelR: 0.4, clearance: 0.24,
    soundFreq: 106, soundGrowl: 0.5, color: "#2b2f36", cabin: [-0.36, 0.16], beltline: 0.64,
    roofWidth: 0.82, noseDrop: 0.18, tailRise: 0.03,
  }),
  V({
    id: "lamborghini_huracan",
    name: "Lamborghini Huracán",
    nameFa: "لامبورگینی هوراکان",
    brand: "Lamborghini",
    country: "intl",
    klass: "super",
    tagline: "The fastest car in the game. 330 km/h and a V10 that never stops screaming.",
    taglineFa: "سریع‌ترین خودروی بازی؛ ۳۳۰ کیلومتر بر ساعت با V10 نعره‌زن.",
    mass: 1520, power: 640, topSpeed: 330, accel: 12.4, brake: 13.2, grip: 1.94,
    drift: 0.5, offroad: 0.16, steer: 35, gears: 7, idleRpm: 950, redlineRpm: 8500,
    len: 4.52, wid: 1.99, hei: 1.17, wheelbase: 2.62, track: 1.72, wheelR: 0.36, clearance: 0.1,
    soundFreq: 138, soundGrowl: 0.72, color: "#f5d300", cabin: [-0.2, 0.2], beltline: 0.62,
    roofWidth: 0.7, noseDrop: 0.3, tailRise: 0.0,
  }),
  V({
    id: "audi_rs",
    name: "Audi RS 6",
    nameFa: "آئودی RS6",
    brand: "Audi",
    country: "intl",
    klass: "sport",
    tagline: "Quattro grip, estate practicality, supercar pace.",
    taglineFa: "چسبندگی کواترو، فضای استیشن و سرعت سوپراسپرت.",
    mass: 1980, power: 590, topSpeed: 305, accel: 10.6, brake: 12.2, grip: 1.8,
    drift: 0.34, offroad: 0.34, steer: 33, gears: 8, idleRpm: 800, redlineRpm: 7200,
    len: 4.98, wid: 1.95, hei: 1.46, wheelbase: 2.93, track: 1.68, wheelR: 0.37, clearance: 0.13,
    soundFreq: 116, soundGrowl: 0.56, color: "#6b7280", cabin: [-0.4, 0.12], beltline: 0.62,
    roofWidth: 0.8, noseDrop: 0.19, tailRise: 0.02,
  }),
  V({
    id: "chevrolet_camaro",
    name: "Chevrolet Camaro SS",
    nameFa: "شورولت کامارو SS",
    brand: "Chevrolet",
    country: "intl",
    klass: "muscle",
    tagline: "Big V8, huge torque, clouds of tyre smoke on demand.",
    taglineFa: "V8 بزرگ با گشتاور عظیم و دود لاستیک به‌اندازه کافی.",
    mass: 1740, power: 455, topSpeed: 275, accel: 9.6, brake: 11.4, grip: 1.58,
    drift: 0.7, offroad: 0.28, steer: 32, gears: 6, idleRpm: 720, redlineRpm: 6600,
    len: 4.78, wid: 1.92, hei: 1.35, wheelbase: 2.81, track: 1.66, wheelR: 0.36, clearance: 0.12,
    soundFreq: 100, soundGrowl: 0.68, color: "#b91c1c", cabin: [-0.2, 0.2], beltline: 0.6,
    roofWidth: 0.76, noseDrop: 0.2, tailRise: 0.05,
  }),
  V({
    id: "ford_mustang",
    name: "Ford Mustang GT",
    nameFa: "فورد ماستنگ GT",
    brand: "Ford",
    country: "intl",
    klass: "muscle",
    tagline: "The original pony car. Endless power slides, endless fun.",
    taglineFa: "پونی‌کار اصیل؛ دریفت‌های بی‌پایان.",
    mass: 1710, power: 460, topSpeed: 278, accel: 9.8, brake: 11.2, grip: 1.55,
    drift: 0.72, offroad: 0.28, steer: 32, gears: 6, idleRpm: 720, redlineRpm: 7000,
    len: 4.79, wid: 1.92, hei: 1.38, wheelbase: 2.72, track: 1.64, wheelR: 0.36, clearance: 0.12,
    soundFreq: 102, soundGrowl: 0.7, color: "#2563eb", cabin: [-0.2, 0.19], beltline: 0.6,
    roofWidth: 0.76, noseDrop: 0.21, tailRise: 0.05,
  }),
  V({
    id: "dodge_challenger",
    name: "Dodge Challenger Hellcat",
    nameFa: "دوج چلنجر هلکت",
    brand: "Dodge",
    country: "intl",
    klass: "muscle",
    tagline: "717 horsepower of supercharged bad ideas. Smoke generator included.",
    taglineFa: "۷۱۷ اسب بخار ایده‌های بد سوپرشارژ؛ دودساز همراه دارد.",
    mass: 1920, power: 717, topSpeed: 290, accel: 10.2, brake: 11.0, grip: 1.5,
    drift: 0.78, offroad: 0.26, steer: 31, gears: 8, idleRpm: 700, redlineRpm: 6400,
    len: 5.02, wid: 1.98, hei: 1.45, wheelbase: 2.95, track: 1.68, wheelR: 0.37, clearance: 0.13,
    soundFreq: 92, soundGrowl: 0.8, color: "#111827", cabin: [-0.16, 0.2], beltline: 0.62,
    roofWidth: 0.78, noseDrop: 0.16, tailRise: 0.04,
  }),
];

export const VEHICLE_MAP: Record<string, VehicleSpec> = Object.fromEntries(
  VEHICLES.map((v) => [v.id, v]),
);

export function getVehicle(id: string | undefined | null): VehicleSpec {
  return (id && VEHICLE_MAP[id]) || VEHICLES[0];
}

export const VEHICLE_CLASS_LABEL: Record<VehicleClass, { en: string; fa: string }> = {
  hatch: { en: "Hatchback", fa: "هاچ‌بک" },
  sedan: { en: "Sedan", fa: "سدان" },
  sport: { en: "Sport", fa: "اسپرت" },
  super: { en: "Supercar", fa: "سوپراسپرت" },
  muscle: { en: "Muscle", fa: "ماسل" },
  suv: { en: "SUV", fa: "شاسی‌بلند" },
  pickup: { en: "Pickup", fa: "وانت" },
};
