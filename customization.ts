import type { VehicleSpec } from "./vehicles";

export type PaintFinish = "gloss" | "matte" | "metallic" | "chrome";
export type TireType = "street" | "sport" | "drift" | "offroad";

export interface Customization {
  paint: string;
  paintFinish: PaintFinish;
  rimColor: string;
  rimSize: number; // 0..2
  tireType: TireType;
  rideHeight: number; // -1..1  (lower .. raise)
  frontBumper: number; // 0..2
  rearBumper: number; // 0..2
  spoiler: number; // 0..2
  headlightTint: string;
  taillightTint: string;
  windowTint: number; // 0..1
  plate: string;
  exhaust: number; // 0..2
  interiorColor: string;
  dashColor: string;
  steeringWheel: number; // 0..2
  cabinTrim: string;
  // performance, 0..3, all free
  engine: number;
  accel: number;
  brakes: number;
  suspension: number;
  handling: number;
  transmission: number;
  topSpeed: number;
}

export const MAX_LEVEL = 3;

export function defaultCustomization(spec: VehicleSpec): Customization {
  return {
    paint: spec.color,
    paintFinish: "gloss",
    rimColor: "#c8ccd2",
    rimSize: 1,
    tireType: "street",
    rideHeight: 0,
    frontBumper: 0,
    rearBumper: 0,
    spoiler: 0,
    headlightTint: "#ffffff",
    taillightTint: "#ff2b2b",
    windowTint: 0.35,
    plate: "12ZIR401",
    exhaust: 0,
    interiorColor: "#1b1d22",
    dashColor: "#24272e",
    steeringWheel: 0,
    cabinTrim: "#3a3f48",
    engine: 0,
    accel: 0,
    brakes: 0,
    suspension: 0,
    handling: 0,
    transmission: 0,
    topSpeed: 0,
  };
}

const clampLevel = (v: unknown, fallback = 0) => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.max(0, Math.min(MAX_LEVEL, n));
};

const hex = (v: unknown, fallback: string) =>
  typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;

/** Merge unknown json into a valid customization object. */
export function normalizeCustomization(
  raw: unknown,
  spec: VehicleSpec,
): Customization {
  const d = defaultCustomization(spec);
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const finish = r.paintFinish;
  const tire = r.tireType;
  return {
    paint: hex(r.paint, d.paint),
    paintFinish:
      finish === "matte" || finish === "metallic" || finish === "chrome"
        ? finish
        : "gloss",
    rimColor: hex(r.rimColor, d.rimColor),
    rimSize: clampLevel(r.rimSize, d.rimSize),
    tireType:
      tire === "sport" || tire === "drift" || tire === "offroad" ? tire : "street",
    rideHeight:
      typeof r.rideHeight === "number" && Number.isFinite(r.rideHeight)
        ? Math.max(-1, Math.min(1, r.rideHeight))
        : 0,
    frontBumper: clampLevel(r.frontBumper),
    rearBumper: clampLevel(r.rearBumper),
    spoiler: clampLevel(r.spoiler),
    headlightTint: hex(r.headlightTint, d.headlightTint),
    taillightTint: hex(r.taillightTint, d.taillightTint),
    windowTint:
      typeof r.windowTint === "number" && Number.isFinite(r.windowTint)
        ? Math.max(0, Math.min(1, r.windowTint))
        : d.windowTint,
    plate:
      typeof r.plate === "string" && r.plate.trim().length > 0
        ? r.plate.trim().slice(0, 12).toUpperCase()
        : d.plate,
    exhaust: clampLevel(r.exhaust),
    interiorColor: hex(r.interiorColor, d.interiorColor),
    dashColor: hex(r.dashColor, d.dashColor),
    steeringWheel: clampLevel(r.steeringWheel),
    cabinTrim: hex(r.cabinTrim, d.cabinTrim),
    engine: clampLevel(r.engine),
    accel: clampLevel(r.accel),
    brakes: clampLevel(r.brakes),
    suspension: clampLevel(r.suspension),
    handling: clampLevel(r.handling),
    transmission: clampLevel(r.transmission),
    topSpeed: clampLevel(r.topSpeed),
  };
}

export interface EffectiveSpec {
  spec: VehicleSpec;
  mass: number;
  topSpeedMs: number;
  engineAccel: number; // m/s^2 at low speed
  brakeDecel: number;
  grip: number;
  drift: number;
  offroad: number;
  steerRad: number;
  gears: number;
  clearance: number;
  redline: number;
  idle: number;
  power: number;
  rollStiffness: number;
  shiftTime: number;
}

/** Every modification visible in the garage changes these numbers. */
export function applyCustomization(
  spec: VehicleSpec,
  c: Customization,
): EffectiveSpec {
  let grip = spec.grip;
  let drift = spec.drift;
  let offroad = spec.offroad;
  let top = spec.topSpeed;
  let accel = spec.accel;
  let brake = spec.brake;
  let steer = spec.steer;
  let clearance = spec.clearance;
  let gears = spec.gears;
  let power = spec.power;

  // tyres + wheels
  switch (c.tireType) {
    case "sport":
      grip *= 1.09;
      drift *= 0.9;
      break;
    case "drift":
      grip *= 0.96;
      drift *= 1.22;
      break;
    case "offroad":
      grip *= 0.94;
      offroad = Math.min(1, offroad + 0.32);
      drift *= 1.06;
      break;
    default:
      break;
  }
  grip *= 1 + 0.02 * c.rimSize;

  // ride height
  clearance += c.rideHeight * 0.035;
  if (c.rideHeight > 0) {
    offroad = Math.min(1, offroad + 0.08 * c.rideHeight);
    grip *= 1 - 0.03 * c.rideHeight;
  } else {
    grip *= 1 - 0.035 * c.rideHeight;
  }

  // performance upgrades (free)
  power *= 1 + 0.075 * c.engine;
  accel *= 1 + 0.07 * c.engine + 0.065 * c.accel;
  brake *= 1 + 0.075 * c.brakes;
  grip *= 1 + 0.022 * c.suspension + 0.018 * c.handling;
  steer *= 1 + 0.045 * c.handling;
  top *= 1 + 0.045 * c.topSpeed;
  accel *= 1 + 0.03 * c.transmission;

  const rollStiffness = 1 + 0.16 * c.suspension;
  const shiftTime = Math.max(0.07, 0.2 - 0.045 * c.transmission);

  return {
    spec,
    mass: spec.mass,
    topSpeedMs: top / 3.6,
    engineAccel: accel,
    brakeDecel: brake,
    grip,
    drift: Math.min(1.35, drift),
    offroad: Math.min(1, offroad),
    steerRad: (steer * Math.PI) / 180,
    gears: Math.max(4, gears + (c.transmission >= 3 ? 1 : 0)),
    clearance,
    redline: spec.redlineRpm,
    idle: spec.idleRpm,
    power,
    rollStiffness,
    shiftTime,
  };
}

export const PAINT_SWATCHES = [
  "#f8fafc",
  "#0f172a",
  "#94a3b8",
  "#dc2626",
  "#f97316",
  "#facc15",
  "#22c55e",
  "#0ea5e9",
  "#1d4ed8",
  "#7c3aed",
  "#db2777",
  "#7c2d12",
];

export const RIM_SWATCHES = ["#c8ccd2", "#111827", "#e8b93b", "#94a3b8", "#f8fafc", "#b91c1c", "#0ea5e9", "#4ade80"];

export const INTERIOR_SWATCHES = ["#1b1d22", "#3b2f2a", "#4d0f14", "#dcd6c8", "#23303f", "#5a4a2f"];

export const TIRE_LABELS: Record<TireType, { en: string; fa: string }> = {
  street: { en: "Street", fa: "معمولی" },
  sport: { en: "Sport", fa: "اسپرت" },
  drift: { en: "Drift", fa: "دریفت" },
  offroad: { en: "Off-road", fa: "خاکی" },
};

export const FINISH_LABELS: Record<PaintFinish, { en: string; fa: string }> = {
  gloss: { en: "Gloss", fa: "براق" },
  matte: { en: "Matte", fa: "مات" },
  metallic: { en: "Metallic", fa: "متالیک" },
  chrome: { en: "Chrome", fa: "کروم" },
};
