export type GraphicsQuality = "low" | "medium" | "high";
export type CameraMode = "chase" | "near" | "hood" | "cockpit";
export type TransmissionMode = "auto" | "manual";
export type SteeringMode = "buttons" | "tilt";
export type TimeOfDay = "dynamic" | "day" | "sunset" | "night";
export type Weather = "clear" | "rain";

export interface GameSettings {
  graphics: GraphicsQuality;
  camera: CameraMode;
  cameraDistance: number; // 3..9
  cameraHeight: number; // 0.8..3
  fov: number; // 55..95
  cameraShake: boolean;
  steeringMode: SteeringMode;
  steeringSensitivity: number; // 0.5..2
  transmission: TransmissionMode;
  masterVolume: number; // 0..1
  engineVolume: number; // 0..1
  sfxVolume: number; // 0..1
  minimapRotate: boolean;
  minimapZoom: number; // 0.7..1.5
  timeOfDay: TimeOfDay;
  weather: Weather;
  showHints: boolean;
  dynamicResolution: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  graphics: "medium",
  camera: "chase",
  cameraDistance: 5.6,
  cameraHeight: 1.9,
  fov: 68,
  cameraShake: true,
  steeringMode: "buttons",
  steeringSensitivity: 1,
  transmission: "auto",
  masterVolume: 0.8,
  engineVolume: 0.85,
  sfxVolume: 0.8,
  minimapRotate: true,
  minimapZoom: 1,
  timeOfDay: "dynamic",
  weather: "clear",
  showHints: true,
  dynamicResolution: true,
};

const num = (v: unknown, fallback: number, min: number, max: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.max(min, Math.min(max, n));
};

export function normalizeSettings(raw: unknown): GameSettings {
  const d = DEFAULT_SETTINGS;
  if (!raw || typeof raw !== "object") return { ...d };
  const r = raw as Record<string, unknown>;
  return {
    graphics:
      r.graphics === "low" || r.graphics === "high" ? r.graphics : "medium",
    camera:
      r.camera === "near" || r.camera === "hood" || r.camera === "cockpit"
        ? r.camera
        : "chase",
    cameraDistance: num(r.cameraDistance, d.cameraDistance, 3, 9),
    cameraHeight: num(r.cameraHeight, d.cameraHeight, 0.8, 3.2),
    fov: num(r.fov, d.fov, 55, 95),
    cameraShake: r.cameraShake !== false,
    steeringMode: r.steeringMode === "tilt" ? "tilt" : "buttons",
    steeringSensitivity: num(r.steeringSensitivity, d.steeringSensitivity, 0.5, 2),
    transmission: r.transmission === "manual" ? "manual" : "auto",
    masterVolume: num(r.masterVolume, d.masterVolume, 0, 1),
    engineVolume: num(r.engineVolume, d.engineVolume, 0, 1),
    sfxVolume: num(r.sfxVolume, d.sfxVolume, 0, 1),
    minimapRotate: r.minimapRotate !== false,
    minimapZoom: num(r.minimapZoom, d.minimapZoom, 0.7, 1.5),
    timeOfDay:
      r.timeOfDay === "day" || r.timeOfDay === "sunset" || r.timeOfDay === "night"
        ? r.timeOfDay
        : "dynamic",
    weather: r.weather === "rain" ? "rain" : "clear",
    showHints: r.showHints !== false,
    dynamicResolution: r.dynamicResolution !== false,
  };
}

export const QUALITY_PRESETS: Record<
  GraphicsQuality,
  {
    pixelRatio: number;
    shadowMap: number;
    shadows: boolean;
    trees: number;
    drawDistance: number;
    rain: boolean;
    antialias: boolean;
    reflection: boolean;
  }
> = {
  low: {
    pixelRatio: 1,
    shadowMap: 512,
    shadows: false,
    trees: 0.35,
    drawDistance: 900,
    rain: false,
    antialias: false,
    reflection: false,
  },
  medium: {
    pixelRatio: 1.35,
    shadowMap: 1024,
    shadows: true,
    trees: 0.7,
    drawDistance: 1500,
    rain: true,
    antialias: true,
    reflection: true,
  },
  high: {
    pixelRatio: 2,
    shadowMap: 2048,
    shadows: true,
    trees: 1,
    drawDistance: 2200,
    rain: true,
    antialias: true,
    reflection: true,
  },
};
