/**
 * Deterministic open-world definition.
 * Shared between the renderer, the physics/collision code and the minimap.
 *
 * World layout (6 km x 6 km):
 *  - East: the city (grid of 168 blocks, avenues, alleys, courtyards, garages)
 *  - West/North: countryside with hills, a river, a lake and a 10 km drift loop
 *  - North-west: the spiral "Borz Tower" with a drivable ramp to a 236 m deck
 */

export const WORLD_HALF = 3000;
export const WATER_Y = -2.2;
export const CITY = { x0: 400, x1: 2300, z0: -1400, z1: 800 };
export const TOWER = {
  x: -1950,
  z: -1950,
  coreR: 50,
  height: 272,
  deckY: 236,
  deckInner: 54,
  deckOuter: 134,
  rampR0: 122,
  growth: 38,
  turns: 2.05,
  halfW: 9.5,
  rampY0: 0.2,
};
export const RAMP_END_THETA = Math.PI * 2 * TOWER.turns;
export const RAMP_END_R = TOWER.rampR0 + TOWER.growth * TOWER.turns;
export const RAMP_END_ANGLE = RAMP_END_THETA - Math.PI * 2 * Math.floor(TOWER.turns);

export type Surface = "road" | "concrete" | "grass" | "dirt" | "water";

/* ------------------------------------------------------------------ noise */

function hash(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += vnoise(x * freq, y * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/* ------------------------------------------------------------------ water */

export const RIVER: [number, number][] = [
  [-2430, -1760], [-2450, -1200], [-2300, -800], [-1950, -780], [-1500, -620],
  [-1100, -300], [-800, 0], [-600, 350], [-450, 700], [-350, 1100],
  [-300, 1500], [-250, 2100],
];
export const LAKES = [{ x: -2400, z: -1780, r: 250 }];

const RIVER_BOX = { x0: -2560, x1: -140, z0: -1900, z1: 2200 };

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1e-6;
  let t = ((px - ax) * dx + (pz - az) * dz) / len2;
  t = clamp(t, 0, 1);
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return Math.hypot(px - cx, pz - cz);
}

function riverDist(x: number, z: number): number {
  if (x < RIVER_BOX.x0 || x > RIVER_BOX.x1 || z < RIVER_BOX.z0 || z > RIVER_BOX.z1) {
    return 9999;
  }
  let best = 9999;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const d = segDist(x, z, RIVER[i][0], RIVER[i][1], RIVER[i + 1][0], RIVER[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

function waterCarve(x: number, z: number): number {
  let carve = 1 - smoothstep(0, 78, riverDist(x, z));
  for (const l of LAKES) {
    const d = Math.hypot(x - l.x, z - l.z) - l.r;
    const c = 1 - smoothstep(0, 110, d);
    if (c > carve) carve = c;
  }
  return carve;
}

/* ---------------------------------------------------------------- terrain */

function flatMask(x: number, z: number): number {
  const dx = Math.max(CITY.x0 - x, 0, x - CITY.x1);
  const dz = Math.max(CITY.z0 - z, 0, z - CITY.z1);
  const cityD = Math.hypot(dx, dz);
  const city = smoothstep(0, 340, cityD);
  const tower = smoothstep(300, 620, Math.hypot(x - TOWER.x, z - TOWER.z));
  return Math.min(city, tower);
}

/** Analytic terrain height (no raycasting needed anywhere). */
export function terrainHeight(x: number, z: number): number {
  const hills = fbm(x * 0.00085 + 11.3, z * 0.00085 - 5.7, 4);
  const bumps = fbm(x * 0.0062 + 3.1, z * 0.0062 + 8.2, 2);
  const ridges = fbm(x * 0.0021 - 21.4, z * 0.0021 + 14.9, 3);
  let h = (hills - 0.44) * 52 + (bumps - 0.5) * 2.4 + (ridges - 0.5) * 15;

  // Mountain ring that closes the world off naturally.
  const edge = Math.max(Math.abs(x), Math.abs(z));
  h += smoothstep(2480, 3000, edge) * 165;

  // City plateau + tower pad are flat.
  h *= flatMask(x, z);

  // River and lake carve (always below the water plane).
  const carve = waterCarve(x, z);
  if (carve > 0.001) {
    const bed = WATER_Y - 3.4;
    h = lerp(h, bed, carve);
  }
  return h;
}

export function insideCity(x: number, z: number, margin = 0): boolean {
  return (
    x > CITY.x0 - margin && x < CITY.x1 + margin && z > CITY.z0 - margin && z < CITY.z1 + margin
  );
}

/* ------------------------------------------------------------ road pieces */

export type RoadKind = "city" | "avenue" | "country" | "dirt";

export interface RoadPoint {
  x: number;
  z: number;
  y: number;
}
export interface Road {
  id: string;
  kind: RoadKind;
  width: number;
  closed: boolean;
  pts: RoadPoint[];
}

function catmull(points: [number, number][], spacing: number, closed: boolean): [number, number][] {
  const out: [number, number][] = [];
  const n = points.length;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i % n];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const a = closed ? p0 : points[Math.max(0, i - 1)];
    const b = p1;
    const c = p2;
    const d = closed ? p3 : points[Math.min(n - 1, i + 2)];
    const dist = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const steps = Math.max(1, Math.round(dist / spacing));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 * (2 * b[0] + (-a[0] + c[0]) * t + (2 * a[0] - 5 * b[0] + 4 * c[0] - d[0]) * t2 +
          (-a[0] + 3 * b[0] - 3 * c[0] + d[0]) * t3);
      const z =
        0.5 * (2 * b[1] + (-a[1] + c[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t2 +
          (-a[1] + 3 * b[1] - 3 * c[1] + d[1]) * t3);
      out.push([x, z]);
    }
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

const ROAD_CELL = 40;

function cellKey(cx: number, cz: number): number {
  return (cx + 4096) * 8192 + (cz + 4096);
}

function sampleRoadY(pts: [number, number][], closed: boolean): RoadPoint[] {
  const n = pts.length;
  const base = pts.map(([x, z]) => terrainHeight(x, z));
  const overWater = base.map((y) => y < WATER_Y + 1.4);
  // The bridge deck follows the highest nearby land so the approach is smooth.
  const bridge = base.map((_, i) => {
    let m = WATER_Y + 3.5;
    for (let k = -14; k <= 14; k++) {
      const j = closed ? (i + k + n) % n : clamp(i + k, 0, n - 1);
      if (base[j] > m) m = base[j];
    }
    return m;
  });
  let y = base.map((b, i) => (overWater[i] ? Math.max(b, bridge[i]) : b));
  for (let pass = 0; pass < 3; pass++) {
    const next = y.slice();
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let cnt = 0;
      for (let k = -2; k <= 2; k++) {
        const j = closed ? (i + k + n) % n : clamp(i + k, 0, n - 1);
        sum += y[j];
        cnt++;
      }
      next[i] = sum / cnt;
    }
    y = next;
  }
  return pts.map(([x, z], i) => ({ x, z, y: Math.max(y[i], base[i]) + 0.1 }));
}

/* ------------------------------------------------------------- world data */

export interface Block {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  kind: number; // 0 tower, 1 apartments, 2 courtyard, 3 park, 4 parking, 5 industrial, 6 garage
}

export interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  kind: 0 | 1 | 2; // glass tower / apartment / shed
  color: number;
  y: number;
}

export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y0: number;
  y1: number;
}
export interface FloorRegion {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  kind: "flat" | "rampZ" | "rampX";
  y0: number;
  y1: number;
}
export interface Tree {
  x: number;
  y: number;
  z: number;
  s: number;
  kind: 0 | 1;
}
export interface Secret {
  id: string;
  name: string;
  nameFa: string;
  x: number;
  z: number;
  kind: "garage" | "courtyard" | "barn" | "hideout" | "clearing";
}
export interface Poi {
  id: string;
  name: string;
  nameFa: string;
  x: number;
  z: number;
  kind: "tower" | "center" | "lake" | "bridge" | "park" | "view";
}

export interface WorldData {
  roads: Road[];
  blocks: Block[];
  buildings: Building[];
  boxes: Box[];
  trees: Tree[];
  floors: FloorRegion[];
  secrets: Secret[];
  pois: Poi[];
  roadGrid: Map<number, number[]>;
  boxGrid: Map<number, number[]>;
  ramps: { x0: number; z0: number; x1: number; z1: number; y: number }[];
  courtyards: { x: number; z: number }[];
}

let cached: WorldData | null = null;

const V_ROADS = 13; // 400 .. 2200
const H_ROADS = 15; // -1400 .. 700
const PITCH = 150;
const BLOCK_CELL = 30;

export function roadX(i: number): number {
  return CITY.x0 + i * PITCH;
}
export function roadZ(j: number): number {
  return CITY.z0 + j * PITCH;
}
export function roadWidthX(i: number): number {
  return i % 4 === 0 ? 36 : 22;
}
export function roadWidthZ(j: number): number {
  return j % 5 === 0 ? 36 : 22;
}

function buildWorld(): WorldData {
  const roads: Road[] = [];
  const blocks: Block[] = [];
  const buildings: Building[] = [];
  const boxes: Box[] = [];
  const trees: Tree[] = [];
  const floors: FloorRegion[] = [];
  const secrets: Secret[] = [];
  const pois: Poi[] = [];
  const courtyards: { x: number; z: number }[] = [];
  const ramps: WorldData["ramps"] = [];

  /* ---------------------------------------------------------- city roads */
  for (let i = 0; i < V_ROADS; i++) {
    const x = roadX(i);
    const w = roadWidthX(i);
    const pts: [number, number][] = [];
    for (let z = CITY.z0 - 4; z <= CITY.z1 + 4; z += 12.5) pts.push([x, z]);
    roads.push({
      id: `v${i}`,
      kind: w > 30 ? "avenue" : "city",
      width: w,
      closed: false,
      pts: sampleRoadY(pts, false),
    });
  }
  for (let j = 0; j < H_ROADS; j++) {
    const z = roadZ(j);
    const w = roadWidthZ(j);
    const pts: [number, number][] = [];
    for (let x = CITY.x0 - 4; x <= CITY.x1 + 4; x += 12.5) pts.push([x, z]);
    roads.push({
      id: `h${j}`,
      kind: w > 30 ? "avenue" : "city",
      width: w,
      closed: false,
      pts: sampleRoadY(pts, false),
    });
  }

  /* ------------------------------------------------------ country roads */
  const highway: [number, number][] = [
    [roadX(0), -500], [200, -520], [-150, -560], [-520, -580], [-900, -600],
    [-1300, -610], [-1700, -600], [-2100, -610], [-2500, -640], [-2880, -700],
  ];
  roads.push({
    id: "highway",
    kind: "avenue",
    width: 30,
    closed: false,
    pts: sampleRoadY(catmull(highway, 9, false), false),
  });

  const loop: [number, number][] = [
    [-1500, -1320], [-800, -1360], [-150, -1240], [180, -760], [200, -150],
    [60, 420], [-420, 780], [-1100, 900], [-1850, 760], [-2500, 400],
    [-2760, -250], [-2620, -900], [-2100, -1200],
  ];
  roads.push({
    id: "loop",
    kind: "country",
    width: 20,
    closed: true,
    pts: sampleRoadY(catmull(loop, 8, true), true),
  });

  // countryside connectors
  const connectors: { id: string; kind: RoadKind; w: number; pts: [number, number][] }[] = [
    { id: "connA", kind: "country", w: 16, pts: [[-900, -600], [-950, -900], [-800, -1200], [-790, -1360]] },
    { id: "connB", kind: "country", w: 16, pts: [[-2100, -610], [-2180, -900], [-2300, -1080], [-2120, -1200]] },
    { id: "connC", kind: "country", w: 16, pts: [[roadX(0), 300], [300, 380], [260, 720], [60, 420]] },
    { id: "towerAccess", kind: "country", w: 18, pts: [[-1500, -1320], [-1600, -1620], [-1740, -1830], [-1834, -1950]] },
  ];
  for (const c of connectors) {
    roads.push({
      id: c.id,
      kind: c.kind,
      width: c.w,
      closed: false,
      pts: sampleRoadY(catmull(c.pts, 8, false), false),
    });
  }

  // Hidden dirt tracks (concealed routes to secret locations)
  const dirtTracks: { id: string; pts: [number, number][] }[] = [
    { id: "dirtA", pts: [[-1850, 760], [-1900, 1080], [-2060, 1320], [-2260, 1380]] },
    { id: "dirtB", pts: [[-1100, 900], [-1180, 1220], [-1420, 1420], [-1700, 1500]] },
    { id: "dirtC", pts: [[-2620, -900], [-2680, -1180], [-2560, -1500], [-2380, -1620]] },
    { id: "dirtD", pts: [[180, -760], [420, -980], [700, -1120], [900, -1230]] },
  ];
  for (const d of dirtTracks) {
    roads.push({
      id: d.id,
      kind: "dirt",
      width: 9,
      closed: false,
      pts: sampleRoadY(catmull(d.pts, 7, false), false),
    });
  }

  /* -------------------------------------------------------- city blocks */
  let garageCount = 0;
  let courtyardCount = 0;
  for (let bi = 0; bi < V_ROADS - 1; bi++) {
    for (let bj = 0; bj < H_ROADS - 1; bj++) {
      const x0 = roadX(bi) + roadWidthX(bi) / 2;
      const x1 = roadX(bi + 1) - roadWidthX(bi + 1) / 2;
      const z0 = roadZ(bj) + roadWidthZ(bj) / 2;
      const z1 = roadZ(bj + 1) - roadWidthZ(bj + 1) / 2;
      const bw = x1 - x0;
      const bd = z1 - z0;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const r = hash(bi * 7 + 13, bj * 11 + 5);
      const r2 = hash(bi * 31 + 7, bj * 17 + 3);

      let kind = 0;
      if (r < 0.13) kind = 0;
      else if (r < 0.36) kind = 1;
      else if (r < 0.55) kind = 1;
      else if (r < 0.7) kind = 2;
      else if (r < 0.82) kind = 3;
      else if (r < 0.9) kind = 4;
      else kind = 5;

      // three underground garages in fixed, deterministic blocks
      const garageSlot =
        (bi === 3 && bj === 4) || (bi === 8 && bj === 9) || (bi === 5 && bj === 12);
      if (garageSlot) {
        kind = 6;
        garageCount++;
      }
      blocks.push({ x0, z0, x1, z1, kind });

      if (kind === 0) {
        const w = bw * 0.6;
        const d = bd * 0.6;
        const h = 58 + r2 * 82;
        buildings.push({ x: cx, z: cz, w, d, h, kind: 0, color: 0.75 + r2 * 0.25, y: 0 });
      } else if (kind === 1) {
        const cols = bw > 110 ? 2 : 1;
        const rows = bd > 110 ? 2 : 1;
        const cw = bw / cols;
        const cd = bd / rows;
        for (let c = 0; c < cols; c++) {
          for (let ro = 0; ro < rows; ro++) {
            const hw = cw * (0.74 + hash(bi + c, bj + ro) * 0.16);
            const hd = cd * (0.74 + hash(bi + ro + 9, bj + c + 4) * 0.16);
            const h = 15 + r2 * 26 + hash(bi * 3 + c, bj * 5 + ro) * 20;
            buildings.push({
              x: x0 + cw * (c + 0.5),
              z: z0 + cd * (ro + 0.5),
              w: hw,
              d: hd,
              h,
              kind: 1,
              color: 0.7 + hash(bi + c * 3, bj + ro * 7) * 0.3,
              y: 0,
            });
          }
        }
      } else if (kind === 2) {
        // Hidden courtyard: buildings ring a small plaza with ONE narrow entry.
        const entrySide = Math.floor(r2 * 4);
        const gapZ = z0 + bd * (0.25 + r2 * 0.5);
        const t = 16; // narrow passage width
        if (entrySide !== 0) {
          buildings.push({ x: x0 + bw * 0.15, z: cz, w: 26, d: bd * 0.94, h: 18 + r2 * 14, kind: 1, color: 0.8, y: 0 });
        }
        if (entrySide !== 1) {
          buildings.push({ x: x1 - bw * 0.15, z: cz, w: 26, d: bd * 0.94, h: 18 + r2 * 12, kind: 1, color: 0.85, y: 0 });
        }
        if (entrySide !== 2) {
          buildings.push({ x: cx, z: z0 + bd * 0.14, w: bw * 0.5, d: 22, h: 16 + r2 * 10, kind: 1, color: 0.78, y: 0 });
        }
        if (entrySide !== 3) {
          buildings.push({ x: cx, z: z1 - bd * 0.14, w: bw * 0.5, d: 22, h: 20 + r2 * 10, kind: 1, color: 0.82, y: 0 });
        }
        void gapZ;
        void t;
        courtyards.push({ x: cx, z: cz });
        courtyardCount++;
        if (courtyardCount <= 2) {
          secrets.push({
            id: `courtyard_${boyId(courtyardCount)}`,
            name: "Hidden courtyard",
            nameFa: "حیاط مخفی",
            x: cx,
            z: cz,
            kind: "courtyard",
          });
        }
      } else if (kind === 3) {
        // park
        for (let k = 0; k < 26; k++) {
          const tx = x0 + hash(bi * 13 + k, bj * 5 + 1) * bw;
          const tz = z0 + hash(bi * 17 + 2, bj * 7 + k) * bd;
          trees.push({
            x: tx,
            y: 0,
            z: tz,
            s: 0.8 + hash(k, bi + bj) * 0.5,
            kind: (k % 3 === 0 ? 1 : 0) as 0 | 1,
          });
        }
      } else if (kind === 4) {
        // open parking lot (good hiding place, no buildings)
        if (r2 > 0.5) {
          buildings.push({ x: cx, z: cz, w: bw * 0.3, d: bd * 0.3, h: 4.5, kind: 2, color: 0.9, y: 0 });
        }
      } else if (kind === 5) {
        for (let k = 0; k < 2; k++) {
          const w = bw * 0.86;
          const d = bd * 0.34;
          const h = 9 + r2 * 6;
          buildings.push({
            x: cx,
            z: z0 + bd * (0.25 + k * 0.5),
            w,
            d,
            h,
            kind: 2,
            color: 0.55 + r2 * 0.2,
            y: 0,
          });
        }
      } else if (kind === 6) {
        // underground garage: apron -> ramp -> room, building on the back half
        const mx = cx;
        const rampTop = z0 + 20;
        const rampBottom = z0 + 56;
        const roomX0 = mx - 17;
        const roomX1 = mx + 17;
        const roomZ1 = Math.min(z1 - 4, rampBottom + 36);
        floors.push({
          x0: mx - 8.5, z0: rampTop, x1: mx + 8.5, z1: rampBottom,
          kind: "rampZ", y0: 0, y1: -5,
        });
        floors.push({
          x0: roomX0, z0: rampBottom, x1: roomX1, z1: roomZ1,
          kind: "flat", y0: -5, y1: -5,
        });
        ramps.push({ x0: mx - 9.5, z0: rampTop, x1: mx + 9.5, z1: rampBottom, y: -5 });
        // perimeter walls (collision) around ramp + room
        const wallT = 2.4;
        boxes.push({ x0: mx - 9.5, z0: rampTop, x1: mx - 8.5, z1: rampBottom, y0: -6, y1: 1 });
        boxes.push({ x0: mx + 8.5, z0: rampTop, x1: mx + 9.5, z1: rampBottom, y0: -6, y1: 1 });
        boxes.push({ x0: roomX0 - wallT, z0: rampBottom, x1: roomX0, z1: roomZ1 + wallT, y0: -6, y1: 1 });
        boxes.push({ x0: roomX1, z0: rampBottom, x1: roomX1 + wallT, z1: roomZ1 + wallT, y0: -6, y1: 1 });
        boxes.push({ x0: roomX0, z0: roomZ1, x1: roomX1, z1: roomZ1 + wallT, y0: -6, y1: 1 });
        buildings.push({
          x: cx, z: roomZ1 + 4 + (z1 - roomZ1) / 2, w: bw * 0.86, d: Math.max(18, z1 - roomZ1 - 6),
          h: 28 + r2 * 30, kind: 1, color: 0.72, y: 0,
        });
        secrets.push({
          id: `garage_${boyId(garageCount)}`,
          name: "Underground garage",
          nameFa: "پارکینگ زیرزمینی",
          x: cx,
          z: rampBottom + 16,
          kind: "garage",
        });
      }
    }
  }

  /* -------------------------------------------------- countryside secrets */
  secrets.push(
    { id: "barn", name: "Remote farm", nameFa: "مزرعه دورافتاده", x: -2260, z: 1380, kind: "barn" },
    { id: "hideout", name: "Riverside hideout", nameFa: "مخفی‌گاه کنار رود", x: -1700, z: 1500, kind: "hideout" },
    { id: "clearing", name: "Forest clearing", nameFa: "تک‌درخت جنگل", x: -2380, z: -1620, kind: "clearing" },
    { id: "layby", name: "Concealed lay-by", nameFa: "پارکینگ مخفی", x: 900, z: -1230, kind: "clearing" },
  );

  // barn + hideout + clearing structures (simple collision boxes + visuals)
  const structures: { x: number; z: number; w: number; d: number; h: number }[] = [
    { x: -2290, z: 1400, w: 16, d: 22, h: 7 },
    { x: -1640, z: 1520, w: 12, d: 14, h: 5 },
    { x: -2420, z: -1600, w: 10, d: 12, h: 5 },
    { x: 930, z: -1240, w: 9, d: 9, h: 4 },
  ];
  for (const s of structures) {
    const y = terrainHeight(s.x, s.z);
    buildings.push({
      x: s.x, z: s.z, w: s.w, d: s.d, h: s.h, kind: 2, color: 0.62 + hash(s.x | 0, s.z | 0) * 0.25, y,
    });
  }

  /* ------------------------------------------------------------ POIs */
  pois.push(
    { id: "tower", name: "Borz Tower", nameFa: "برج بزرگ", x: TOWER.x, z: TOWER.z, kind: "tower" },
    { id: "center", name: "City Centre", nameFa: "مرکز شهر", x: roadX(6), z: roadZ(7), kind: "center" },
    { id: "lake", name: "Lake", nameFa: "دریاچه", x: -2400, z: -1780, kind: "lake" },
    { id: "bridge", name: "River bridge", nameFa: "پل رودخانه", x: -1700, z: -600, kind: "bridge" },
    { id: "view", name: "Scenic viewpoint", nameFa: "چشم‌انداز", x: -700, z: -1180, kind: "view" },
  );

  /* ----------------------------------------------------------- countryside trees */
  const CELL = 65;
  for (let cx = -WORLD_HALF; cx < WORLD_HALF; cx += CELL) {
    for (let cz = -WORLD_HALF; cz < WORLD_HALF; cz += CELL) {
      const x = cx + hash(cx, cz) * CELL;
      const z = cz + hash(cz + 7, cx + 3) * CELL;
      if (insideCity(x, z, 120)) continue;
      const dTower = Math.hypot(x - TOWER.x, z - TOWER.z);
      if (dTower < 330) continue;
      const density = fbm(x * 0.0018 + 5.5, z * 0.0018 - 2.2, 3);
      const edge = Math.max(Math.abs(x), Math.abs(z));
      if (edge > 2450) continue;
      if (hash(Math.round(x), Math.round(z)) > density * 0.95) continue;
      const y = terrainHeight(x, z);
      if (y < WATER_Y + 0.6) continue;
      if (y > 42) continue;
      trees.push({ x, y, z, s: 0.75 + hash(x | 0, z | 0) * 0.85, kind: hash(x | 0, z | 0) < 0.72 ? 0 : 1 });
    }
  }

  /* ---------------------------------------------- spatial index for roads */
  const roadGrid = new Map<number, number[]>();
  const flatRoadSamples: { road: number; i: number; x: number; z: number }[] = [];
  roads.forEach((road, ri) => {
    road.pts.forEach((p, i) => {
      const key = cellKey(Math.floor(p.x / ROAD_CELL), Math.floor(p.z / ROAD_CELL));
      const arr = roadGrid.get(key);
      const idx = flatRoadSamples.length;
      flatRoadSamples.push({ road: ri, i, x: p.x, z: p.z });
      if (arr) arr.push(idx);
      else roadGrid.set(key, [idx]);
    });
  });
  (roadGrid as unknown as { samples: typeof flatRoadSamples }).samples = flatRoadSamples;

  /* --------------------------------------------- spatial index for boxes */
  const boxGrid = new Map<number, number[]>();
  const allBoxes: Box[] = boxes.slice();
  for (const b of buildings) {
    allBoxes.push({
      x0: b.x - b.w / 2, z0: b.z - b.d / 2, x1: b.x + b.w / 2, z1: b.z + b.d / 2,
      y0: b.y - 1, y1: b.y + b.h,
    });
  }
  // tower core
  allBoxes.push({
    x0: TOWER.x - TOWER.coreR * 0.78, z0: TOWER.z - TOWER.coreR * 0.78,
    x1: TOWER.x + TOWER.coreR * 0.78, z1: TOWER.z + TOWER.coreR * 0.78,
    y0: -8, y1: TOWER.height,
  });
  allBoxes.forEach((b, i) => {
    const cx0 = Math.floor(b.x0 / BLOCK_CELL);
    const cx1 = Math.floor(b.x1 / BLOCK_CELL);
    const cz0 = Math.floor(b.z0 / BLOCK_CELL);
    const cz1 = Math.floor(b.z1 / BLOCK_CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = cellKey(cx, cz);
        const arr = boxGrid.get(key);
        if (arr) arr.push(i);
        else boxGrid.set(key, [i]);
      }
    }
  });

  return {
    roads, blocks, buildings, boxes: allBoxes, trees, floors, secrets, pois,
    roadGrid, boxGrid, ramps, courtyards,
  };
}

/** small helper so ids stay stable and readable (a,b,c...) */
function boyId(n: number): string {
  return "abcdefghij"[Math.max(0, n - 1)] ?? String(n);
}

export function getWorld(): WorldData {
  if (!cached) cached = buildWorld();
  return cached;
}

/* ------------------------------------------------------------ queries */

interface RoadHit {
  road: Road;
  y: number;
  dist: number;
  i: number;
  t: number;
}

export function nearestRoad(x: number, z: number): RoadHit | null {
  const w = getWorld();
  const samples = (w.roadGrid as unknown as {
    samples: { road: number; i: number; x: number; z: number }[];
  }).samples;
  const cx = Math.floor(x / ROAD_CELL);
  const cz = Math.floor(z / ROAD_CELL);
  let best: RoadHit | null = null;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const arr = w.roadGrid.get(cellKey(cx + dx, cz + dz));
      if (!arr) continue;
      for (let k = 0; k < arr.length; k++) {
        const s = samples[arr[k]];
        const road = w.roads[s.road];
        const p0 = road.pts[s.i];
        const p1 = road.pts[Math.min(s.i + 1, road.pts.length - 1)];
        const segx = p1.x - p0.x;
        const segz = p1.z - p0.z;
        const len2 = segx * segx + segz * segz || 1e-6;
        let t = ((x - p0.x) * segx + (z - p0.z) * segz) / len2;
        t = clamp(t, 0, 1);
        const px = p0.x + segx * t;
        const pz = p0.z + segz * t;
        const dist = Math.hypot(x - px, z - pz);
        if (dist <= road.width / 2 && (!best || dist < best.dist)) {
          best = { road, y: p0.y + (p1.y - p0.y) * t, dist, i: s.i, t };
        }
      }
    }
  }
  return best;
}

/** Height of the spiral ramp / deck / bridge at the tower, or null. */
export function towerSurface(x: number, z: number, yRef: number): number | null {
  const dx = x - TOWER.x;
  const dz = z - TOWER.z;
  const r = Math.hypot(dx, dz);
  if (r > RAMP_END_R + 40) return null;
  // top deck
  if (r <= TOWER.deckOuter + 0.5 && Math.abs(yRef - TOWER.deckY) < 9) {
    if (r >= TOWER.deckInner - 2) return TOWER.deckY;
  }
  // bridge from ramp end to deck
  {
    const a = RAMP_END_ANGLE;
    const bx0 = TOWER.x + Math.cos(a) * (TOWER.deckOuter - 3);
    const bz0 = TOWER.z + Math.sin(a) * (TOWER.deckOuter - 3);
    const bx1 = TOWER.x + Math.cos(a) * (RAMP_END_R + 6);
    const bz1 = TOWER.z + Math.sin(a) * (RAMP_END_R + 6);
    if (segDist(x, z, bx0, bz0, bx1, bz1) <= TOWER.halfW + 1 && Math.abs(yRef - TOWER.deckY) < 9) {
      return TOWER.deckY;
    }
  }
  // landing pad at the top of the spiral (room to turn onto the bridge)
  {
    const ex = TOWER.x + Math.cos(RAMP_END_ANGLE) * RAMP_END_R;
    const ez = TOWER.z + Math.sin(RAMP_END_ANGLE) * RAMP_END_R;
    if (Math.hypot(x - ex, z - ez) <= 30 && Math.abs(yRef - TOWER.deckY) < 9) {
      return TOWER.deckY;
    }
  }
  // spiral
  let phi = Math.atan2(dz, dx);
  if (phi < 0) phi += Math.PI * 2;
  let best: number | null = null;
  let bestDiff = 9;
  const kMax = Math.ceil(TOWER.turns);
  for (let k = 0; k <= kMax; k++) {
    const theta = phi + Math.PI * 2 * k;
    if (theta > RAMP_END_THETA) continue;
    const rk = TOWER.rampR0 + (TOWER.growth * theta) / (Math.PI * 2);
    if (Math.abs(r - rk) > TOWER.halfW) continue;
    const y = TOWER.rampY0 + ((TOWER.deckY - TOWER.rampY0) * theta) / RAMP_END_THETA;
    const diff = Math.abs(yRef - y);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = y;
    }
  }
  return best;
}

export interface GroundInfo {
  y: number;
  surface: Surface;
}

/** Authoritative ground height + surface type everywhere in the world. */
export function groundAt(x: number, z: number, yRef = 0): GroundInfo {
  const w = getWorld();
  // underground floors
  for (const f of w.floors) {
    if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) continue;
    let y = f.y0;
    if (f.kind === "rampZ") y = lerp(f.y0, f.y1, clamp((z - f.z0) / (f.z1 - f.z0), 0, 1));
    else if (f.kind === "rampX") y = lerp(f.y0, f.y1, clamp((x - f.x0) / (f.x1 - f.x0), 0, 1));
    if (Math.abs(yRef - y) < 2.6) return { y, surface: "concrete" };
  }
  const tower = towerSurface(x, z, yRef);
  if (tower !== null) return { y: tower, surface: "concrete" };

  const hit = nearestRoad(x, z);
  if (hit && Math.abs(yRef - hit.y) < 3.6) {
    return { y: hit.y, surface: hit.road.kind === "dirt" ? "dirt" : "road" };
  }
  const h = terrainHeight(x, z);
  if (h < WATER_Y - 0.04) return { y: h, surface: "water" };
  if (insideCity(x, z)) return { y: h, surface: "concrete" };
  return { y: h, surface: "grass" };
}

export function boxesNear(x: number, z: number): Box[] {
  const w = getWorld();
  const out: Box[] = [];
  const cx = Math.floor(x / BLOCK_CELL);
  const cz = Math.floor(z / BLOCK_CELL);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const arr = w.boxGrid.get(cellKey(cx + dx, cz + dz));
      if (!arr) continue;
      for (const i of arr) out.push(w.boxes[i]);
    }
  }
  return out;
}

export const SURFACE_GRIP: Record<Surface, number> = {
  road: 1,
  concrete: 0.97,
  grass: 0.82,
  dirt: 0.88,
  water: 0.62,
};

/* -------------------------------------------------------------- spawns */

export const SPAWNS = {
  city: { x: roadX(6), z: roadZ(7), yaw: 0 },
  country: { x: -1500, z: -1320, yaw: Math.PI / 2 },
  tower: { x: -1834, z: -1950, yaw: Math.PI / 2 },
  hider: { x: roadX(3), z: roadZ(10), yaw: 0 },
};

/** the spiral ramp centre line, for rendering the driveable ramp mesh */
export function rampPointAt(t: number): { x: number; y: number; z: number } {
  const theta = t * RAMP_END_THETA;
  const r = TOWER.rampR0 + (TOWER.growth * theta) / (Math.PI * 2);
  return {
    x: TOWER.x + Math.cos(theta) * r,
    y: TOWER.rampY0 + ((TOWER.deckY - TOWER.rampY0) * theta) / RAMP_END_THETA,
    z: TOWER.z + Math.sin(theta) * r,
  };
}
