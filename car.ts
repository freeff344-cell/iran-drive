import * as THREE from "three";
import {
  applyCustomization,
  type Customization,
  type EffectiveSpec,
} from "@/lib/customization";
import type { VehicleSpec } from "@/lib/vehicles";
import { plateTexture } from "./textures";
import { boxesNear, groundAt, SURFACE_GRIP, WORLD_HALF, type Surface } from "@/lib/world";

export interface CarInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
}

const EMPTY_INPUT: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

/* -------------------------------------------------------------- geometry */

interface Station {
  z: number;
  w: number;
  y0: number;
  y1: number;
}

/** Loft a car hull through chamfered rings (gives a smooth, believable body). */
function loft(stations: Station[]): THREE.BufferGeometry {
  const ring = (s: Station): [number, number][] => {
    const hw = s.w / 2;
    const h = s.y1 - s.y0;
    const c = Math.min(hw, h) * 0.32;
    return [
      [-hw + c, s.y0],
      [hw - c, s.y0],
      [hw, s.y0 + c],
      [hw, s.y1 - c],
      [hw - c, s.y1],
      [-hw + c, s.y1],
      [-hw, s.y1 - c],
      [-hw, s.y0 + c],
    ];
  };
  const positions: number[] = [];
  const indices: number[] = [];
  const rings = stations.map(ring);
  for (let i = 0; i < stations.length; i++) {
    for (const [x, y] of rings[i]) positions.push(x, y, stations[i].z);
  }
  const N = 8;
  for (let i = 0; i < stations.length - 1; i++) {
    const a = i * N;
    const b = (i + 1) * N;
    for (let k = 0; k < N; k++) {
      const k2 = (k + 1) % N;
      indices.push(a + k, b + k, a + k2);
      indices.push(a + k2, b + k, b + k2);
    }
  }
  // caps
  const capStart = positions.length / 3;
  positions.push(0, (stations[0].y0 + stations[0].y1) / 2, stations[0].z);
  for (let k = 0; k < N; k++) {
    indices.push(capStart, k, (k + 1) % N);
  }
  const capEnd = positions.length / 3;
  const last = (stations.length - 1) * N;
  positions.push(0, (stations[stations.length - 1].y0 + stations[stations.length - 1].y1) / 2, stations[stations.length - 1].z);
  for (let k = 0; k < N; k++) {
    indices.push(capEnd, last + ((k + 1) % N), last + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function quad(
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.computeVertexNormals();
  return g;
}

export function disposeObject(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const textureProperties = [
    "map", "alphaMap", "aoMap", "bumpMap", "displacementMap", "emissiveMap",
    "envMap", "lightMap", "metalnessMap", "normalMap", "roughnessMap",
    "specularMap", "gradientMap",
  ];

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    const list = Array.isArray(material) ? material : material ? [material] : [];
    for (const item of list) {
      materials.add(item);
      const textured = item as THREE.Material & Record<string, unknown>;
      for (const property of textureProperties) {
        const value = textured[property];
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });

  geometries.forEach((geometry) => geometry.dispose());
  textures.forEach((texture) => texture.dispose());
  materials.forEach((material) => material.dispose());
}

/* ------------------------------------------------------------- car model */

export interface CarVisual {
  group: THREE.Group;
  shell: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheels: THREE.Object3D[];
  interior: THREE.Group;
  brakeLights: THREE.MeshStandardMaterial[];
  headLights: THREE.MeshStandardMaterial[];
  paint: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  steering: THREE.Object3D | null;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  cockpitEye: [number, number, number];
}

export function buildCarModel(spec: VehicleSpec, cust: Customization): CarVisual {
  const L = spec.len;
  const W = spec.wid;
  const H = spec.hei;
  const clearance = spec.clearance + cust.rideHeight * 0.035;
  const belt = spec.beltline * H;
  const roof = H;
  const cabR = spec.cabin[0] * L;
  const cabF = spec.cabin[1] * L;
  const wheelR = spec.wheelR + (cust.rimSize - 1) * 0.012;
  const wheelW = cust.tireType === "offroad" ? 0.25 : 0.21;
  const group = new THREE.Group();
  const shell = new THREE.Group();
  group.add(shell);

  const paint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cust.paint),
    metalness: cust.paintFinish === "chrome" ? 0.95 : cust.paintFinish === "metallic" ? 0.7 : 0.3,
    roughness:
      cust.paintFinish === "matte" ? 0.82 : cust.paintFinish === "gloss" ? 0.26 : 0.34,
    envMapIntensity: 1.1,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x0b1118).lerp(new THREE.Color(0x000000), cust.windowTint),
    metalness: 0.55,
    roughness: 0.07,
    transparent: true,
    opacity: 0.42 + cust.windowTint * 0.5,
    envMapIntensity: 1.4,
  });
  const plastic = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.75, metalness: 0.2 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.5, metalness: 0.5 });
  const interiorMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(cust.interiorColor), roughness: 0.85 });
  const dashMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(cust.dashColor), roughness: 0.7 });
  const cabinTrimMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(cust.cabinTrim), roughness: 0.8 });

  /* helper for standard materials */
  const add = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    parent: THREE.Object3D = shell,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  };

  /* ------------------------------------------------------------ body */
  const noseY = belt * (1 - spec.noseDrop);
  const tailTop = spec.klass === "pickup" ? belt * 0.78 : spec.beltline > 0.6 ? belt * 0.97 : belt * 0.92;
  const stations: Station[] = [
    { z: -L / 2, w: W * 0.78, y0: clearance + 0.1, y1: tailTop * 0.94 },
    { z: -L * 0.47, w: W * 0.94, y0: clearance, y1: tailTop },
    { z: cabR - L * 0.02, w: W * 0.99, y0: clearance, y1: belt },
    { z: cabR, w: W * spec.roofWidth, y0: clearance, y1: roof * 0.985 },
    { z: cabF, w: W * spec.roofWidth, y0: clearance, y1: roof },
    { z: cabF + L * 0.09, w: W * 0.93, y0: clearance, y1: belt * 0.99 },
    { z: L * 0.3, w: W * 0.97, y0: clearance, y1: noseY * 1.16 },
    { z: L * 0.46, w: W * 0.92, y0: clearance + 0.02, y1: noseY * 1.06 },
    { z: L / 2, w: W * 0.8, y0: clearance + 0.1, y1: noseY },
  ];
  add(loft(stations), paint);

  /* ------------------------------------------------------------ glass */
  const wsBotL: [number, number, number] = [-W * 0.42, belt * 0.99, cabF + L * 0.085];
  const wsBotR: [number, number, number] = [W * 0.42, belt * 0.99, cabF + L * 0.085];
  const wsTopL: [number, number, number] = [-W * spec.roofWidth * 0.46, roof * 1.0, cabF + 0.02];
  const wsTopR: [number, number, number] = [W * spec.roofWidth * 0.46, roof * 1.0, cabF + 0.02];
  add(quad(wsBotL, wsBotR, wsTopR, wsTopL), glass);

  const rearBase = spec.klass === "sedan" || spec.klass === "sport" || spec.klass === "muscle";
  const rwBotZ = cabR - (rearBase ? L * 0.11 : L * 0.02);
  const rwBotY = rearBase ? belt * 0.94 : belt * 0.99;
  add(
    quad(
      [-W * spec.roofWidth * 0.46, roof * 0.99, cabR - 0.02],
      [W * spec.roofWidth * 0.46, roof * 0.99, cabR - 0.02],
      [W * 0.41, rwBotY, rwBotZ],
      [-W * 0.41, rwBotY, rwBotZ],
    ),
    glass,
  );
  for (const sgn of [-1, 1]) {
    const xb = sgn * (W * 0.495 + 0.012);
    const xt = sgn * (W * spec.roofWidth * 0.5 + 0.015);
    add(
      quad(
        [xb, belt * 0.96, cabR + 0.04],
        [xb, belt * 0.96, cabF - 0.04],
        [xt, roof * 0.94, cabF - 0.08],
        [xt, roof * 0.94, cabR + 0.1],
      ),
      glass,
    );
  }

  /* ------------------------------------------------------- pickup bed */
  if (spec.bed) {
    const bedZ = -L * 0.24;
    add(new THREE.BoxGeometry(W * 0.94, 0.08, L * 0.42), paint).position.set(0, belt * 0.8, bedZ);
    for (const sgn of [-1, 1]) {
      add(new THREE.BoxGeometry(0.08, belt * 0.32, L * 0.42), paint).position.set(
        sgn * W * 0.46,
        belt * 0.92,
        bedZ,
      );
    }
    add(new THREE.BoxGeometry(W * 0.94, belt * 0.32, 0.08), paint).position.set(0, belt * 0.92, -L * 0.47);
  }

  /* --------------------------------------------------------- bumpers */
  const bumperDepth = 0.1 + cust.frontBumper * 0.08;
  const fBump = add(
    new THREE.BoxGeometry(W * (0.82 + cust.frontBumper * 0.08), 0.2 + cust.frontBumper * 0.05, bumperDepth),
    cust.frontBumper > 0 ? trim : plastic,
  );
  fBump.position.set(0, clearance + 0.16, L * 0.47 + bumperDepth * 0.5);
  const rBumperDepth = 0.1 + cust.rearBumper * 0.07;
  const rBump = add(
    new THREE.BoxGeometry(W * (0.84 + cust.rearBumper * 0.06), 0.18 + cust.rearBumper * 0.04, rBumperDepth),
    cust.rearBumper > 0 ? trim : plastic,
  );
  rBump.position.set(0, clearance + 0.18, -L * 0.47 - rBumperDepth * 0.5);

  /* --------------------------------------------------------- spoiler */
  if (cust.spoiler > 0) {
    const wingW = W * (cust.spoiler === 2 ? 0.92 : 0.8);
    const wingY = tailTop + (cust.spoiler === 2 ? 0.2 : 0.06);
    const wingZ = -L * 0.46;
    add(new THREE.BoxGeometry(wingW, 0.045, 0.28), cust.spoiler === 2 ? trim : paint).position.set(
      0,
      wingY,
      wingZ,
    );
    if (cust.spoiler === 2) {
      for (const sgn of [-1, 1]) {
        add(new THREE.BoxGeometry(0.05, 0.2, 0.16), trim).position.set(sgn * wingW * 0.4, wingY - 0.12, wingZ);
      }
    }
  }

  /* ---------------------------------------------------- lights + plate */
  const headMats: THREE.MeshStandardMaterial[] = [];
  const tailMats: THREE.MeshStandardMaterial[] = [];
  for (const sgn of [-1, 1]) {
    const hm = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cust.headlightTint),
      emissive: new THREE.Color(cust.headlightTint),
      emissiveIntensity: 0.6,
      roughness: 0.2,
      metalness: 0.2,
    });
    const hl = add(new THREE.BoxGeometry(W * 0.2, 0.1, 0.06), hm);
    hl.position.set(sgn * W * 0.3, noseY * 0.99, L * 0.485);
    hl.castShadow = false;
    headMats.push(hm);

    const tm = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cust.taillightTint),
      emissive: new THREE.Color(cust.taillightTint),
      emissiveIntensity: 0.5,
      roughness: 0.25,
    });
    const tl = add(new THREE.BoxGeometry(W * 0.2, 0.1, 0.06), tm);
    tl.position.set(sgn * W * 0.3, tailTop * 0.86, -L * 0.492);
    tl.castShadow = false;
    tailMats.push(tm);
  }
  const plateTex = plateTexture(cust.plate);
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.6 });
  const plateGeo = new THREE.PlaneGeometry(0.44, 0.11);
  const rearPlate = add(plateGeo, plateMat);
  rearPlate.position.set(0, clearance + 0.3, -L * 0.5 - 0.012);
  rearPlate.rotation.y = Math.PI;
  rearPlate.castShadow = false;
  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.position.set(0, clearance + 0.26, L * 0.5 + 0.012);
  frontPlate.castShadow = false;
  shell.add(frontPlate);

  /* --------------------------------------------------------- exhaust */
  const pipeR = 0.045 + cust.exhaust * 0.012;
  const pipeCount = cust.exhaust === 0 ? 1 : 2;
  for (let i = 0; i < pipeCount; i++) {
    const pipe = add(new THREE.CylinderGeometry(pipeR, pipeR, 0.2, 10), trim);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(
      pipeCount === 1 ? -W * 0.22 : (i === 0 ? -1 : 1) * W * 0.26,
      clearance + 0.09,
      -L * 0.5 - 0.06,
    );
  }

  /* ---------------------------------------------------------- mirrors */
  for (const sgn of [-1, 1]) {
    const mirror = add(new THREE.BoxGeometry(0.14, 0.07, 0.06), plastic);
    mirror.position.set(sgn * (W * 0.5 + 0.05), belt * 1.0, cabF - L * 0.02);
  }

  /* ----------------------------------------------------- wheel arches */
  for (const sgn of [-1, 1]) {
    for (const zs of [spec.wheelbase / 2, -spec.wheelbase / 2]) {
      const arch = add(new THREE.CylinderGeometry(wheelR + 0.07, wheelR + 0.07, 0.3, 14, 1, true), plastic);
      arch.rotation.z = Math.PI / 2;
      arch.position.set(sgn * (W / 2 - 0.04), wheelR + 0.02, zs);
      arch.castShadow = false;
      (arch.material as THREE.Material).side = THREE.DoubleSide;
    }
  }

  /* ------------------------------------------------------------ wheels */
  const tireColor = cust.tireType === "offroad" ? 0x1a1a18 : 0x101014;
  const tireMat = new THREE.MeshStandardMaterial({ color: tireColor, roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cust.rimColor),
    metalness: 0.9,
    roughness: 0.22,
  });
  const wheels: THREE.Object3D[] = [];
  const frontWheels: THREE.Object3D[] = [];
  for (const zs of [spec.wheelbase / 2, -spec.wheelbase / 2]) {
    for (const sgn of [-1, 1]) {
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 18), tireMat);
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;
      wg.add(tire);
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(wheelR * 0.64, wheelR * 0.64, wheelW + 0.012, 12),
        rimMat,
      );
      rim.rotation.z = Math.PI / 2;
      wg.add(rim);
      const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(wheelR * 0.2, wheelR * 0.2, wheelW + 0.03, 8),
        trim,
      );
      hub.rotation.z = Math.PI / 2;
      wg.add(hub);
      // simple spokes so wheel rotation is visible
      for (let s = 0; s < 5; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(wheelW * 1.04, 0.03, wheelR * 1.1), rimMat);
        spoke.rotation.x = (s / 5) * Math.PI;
        wg.add(spoke);
      }
      wg.position.set(sgn * (W / 2 + 0.005), wheelR, zs);
      group.add(wg);
      wheels.push(wg);
      if (zs > 0) frontWheels.push(wg);
    }
  }

  /* ---------------------------------------------------------- interior */
  const interior = new THREE.Group();
  shell.add(interior);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(W * 0.82, 0.18, 0.34), dashMat);
  dash.position.set(0, belt * 1.0, cabF + L * 0.02);
  interior.add(dash);
  const dashTop = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.06, 0.3), cabinTrimMat);
  dashTop.position.set(0, belt * 1.05, cabF); 
  interior.add(dashTop);
  for (const sgn of [-1, 1]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.14), interiorMat);
    seat.position.set(sgn * W * 0.22, belt * 0.92, cabR + L * 0.14);
    seat.rotation.x = -0.16;
    interior.add(seat);
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.44), interiorMat);
    cushion.position.set(sgn * W * 0.22, belt * 0.74, cabR + L * 0.2);
    interior.add(cushion);
  }
  const console3 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, L * 0.22), dashMat);
  console3.position.set(0, belt * 0.86, (cabR + cabF) / 2);
  interior.add(console3);

  // steering wheel
  const steering = new THREE.Group();
  const rimGeo = new THREE.TorusGeometry(0.15 + cust.steeringWheel * 0.02, 0.022, 8, 20);
  const rimMesh = new THREE.Mesh(rimGeo, cust.steeringWheel === 2 ? trim : interiorMat);
  steering.add(rimMesh);
  for (let s = 0; s < 3; s++) {
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.025, 0.02),
      cust.steeringWheel === 1 ? trim : interiorMat,
    );
    spoke.rotation.z = (s / 3) * Math.PI * 2 + Math.PI / 2;
    steering.add(spoke);
  }
  steering.position.set(-W * 0.22, belt * 0.99, cabF - 0.06);
  steering.rotation.x = -0.35;
  interior.add(steering);

  // cockpit camera anchor (left hand drive)
  const eye: [number, number, number] = [-W * 0.22, belt * 1.06, (cabR + cabF) / 2 - 0.1];

  /* ------------------------------------------------------ collision shape */
  const length = L;
  const width = W;
  const height = H;

  return {
    group,
    shell,
    wheels,
    frontWheels,
    interior,
    brakeLights: tailMats,
    headLights: headMats,
    paint,
    glass,
    steering,
    length,
    width,
    height,
    wheelRadius: wheelR,
    cockpitEye: eye,
  };
}

/* ------------------------------------------------------------------ Car */

export interface CarStepContext {
  transmission: "auto" | "manual";
  onImpact?: (strength: number, kind: "wall" | "car") => void;
}

export class Car {
  spec: VehicleSpec;
  cust: Customization;
  eff: EffectiveSpec;
  visual: CarVisual;

  // physics state
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  yawRate = 0;
  gear = 1;
  rpm = 900;
  shiftTimer = 0;
  damage = 0;
  airborne = false;
  steerAngle = 0;
  wheelSpin = 0;
  slip = 0;
  speed = 0;
  vLong = 0;
  vLat = 0;
  surface: Surface = "road";
  groundedY = 0;
  lastImpact = 0;

  // visual smoothing
  private visPitch = 0;
  private visRoll = 0;
  private visPitchTarget = 0;
  private visRollTarget = 0;
  private bodyY = 0;

  constructor(spec: VehicleSpec, cust: Customization) {
    this.spec = spec;
    this.cust = cust;
    this.eff = applyCustomization(spec, cust);
    this.visual = buildCarModel(spec, cust);
    this.rpm = this.eff.idle;
  }

  get group(): THREE.Group {
    return this.visual.group;
  }

  setVehicle(spec: VehicleSpec, cust: Customization) {
    this.visual.group.parent?.remove(this.visual.group);
    disposeObject(this.visual.group);
    this.visual.group.clear();
    this.spec = spec;
    this.cust = cust;
    this.eff = applyCustomization(spec, cust);
    this.visual = buildCarModel(spec, cust);
    this.gear = 1;
    this.rpm = this.eff.idle;
  }

  setCustomization(cust: Customization) {
    if (JSON.stringify(cust) === JSON.stringify(this.cust)) return;
    this.setVehicle(this.spec, cust);
  }

  reset(x: number, y: number, z: number, yaw: number) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.gear = 1;
    this.rpm = this.eff.idle;
    this.slip = 0;
    this.speed = 0;
    this.airborne = false;
    this.visPitch = 0;
    this.visRoll = 0;
    this.syncTransform();
  }

  applyDeltaV(dx: number, dz: number) {
    this.vx += dx;
    this.vz += dz;
  }

  /** manual gearbox: shift up (+1) or down (-1) */
  shift(delta: number, shiftTime: number) {
    const next = Math.max(-1, Math.min(this.eff.gears, this.gear + delta));
    if (next === this.gear) return;
    this.gear = next;
    this.shiftTimer = shiftTime;
  }

  nudge(dx: number, dz: number) {
    this.x += dx;
    this.z += dz;
  }

  private gearTopSpeed(g: number): number {
    const k = Math.max(1, this.eff.gears);
    return this.eff.topSpeedMs * (0.15 + 0.85 * Math.pow(g / k, 1.1));
  }

  /** fixed step simulation */
  step(dt: number, rawInput: CarInput, ctx: CarStepContext) {
    const input = rawInput ?? EMPTY_INPUT;
    const eff = this.eff;
    const g = 9.81;
    const L = this.spec.wheelbase;
    const a = L * 0.48;
    const b = L * 0.52;
    const mass = eff.mass;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    this.vLong = this.vx * sinY + this.vz * cosY;
    this.vLat = this.vx * cosY - this.vz * sinY;
    const speedAbs = Math.abs(this.vLong);
    this.speed = Math.hypot(this.vx, this.vz);

    // ---- ground
    const ground = groundAt(this.x, this.z, this.y);
    this.surface = ground.surface;
    this.groundedY = ground.y;
    if (this.y - ground.y > 0.2) {
      this.airborne = true;
      this.vy -= 17 * dt;
      this.y += this.vy * dt;
      if (this.y <= ground.y) {
        this.y = ground.y;
        if (this.vy < -5) {
          const s = Math.min(1, -this.vy / 26);
          this.damage = Math.min(0.55, this.damage + s * 0.12);
          ctx.onImpact?.(s * 0.8, "wall");
        }
        this.vy = 0;
        this.airborne = false;
      }
    } else {
      this.airborne = false;
      this.vy = 0;
      this.y = ground.y;
    }

    const surfGrip = SURFACE_GRIP[ground.surface] * (ground.surface === "grass" ? 1 + 0.22 * eff.offroad : 1);
    const onGround = !this.airborne;

    // ---- transmission
    let driveGear = this.gear;
    if (ctx.transmission === "auto") {
      if (this.gear === -1) {
        if (input.throttle > 0.15 && speedAbs < 1.5) driveGear = 1;
      } else if (
        input.brake > 0.18 &&
        input.throttle < 0.1 &&
        speedAbs < 0.8 &&
        !input.handbrake
      ) {
        driveGear = -1;
      }
      if (driveGear > 0) {
        const r = (speedAbs / this.gearTopSpeed(driveGear)) * (eff.redline - eff.idle) + eff.idle;
        if (r > eff.redline * 0.9 && driveGear < eff.gears) {
          driveGear += 1;
          this.shiftTimer = eff.shiftTime;
        } else if (r < eff.redline * 0.42 && driveGear > 1) {
          driveGear -= 1;
          this.shiftTimer = eff.shiftTime * 0.6;
        }
      }
      this.gear = driveGear;
    }
    if (this.shiftTimer > 0) this.shiftTimer -= dt;

    // ---- rpm
    const ratioDen = this.gear === -1 ? this.gearTopSpeed(1) * 0.42 : this.gearTopSpeed(Math.max(1, this.gear));
    const rpmTarget = this.airborne
      ? eff.idle + input.throttle * (eff.redline - eff.idle) * 0.75
      : eff.idle + Math.min(1.05, speedAbs / ratioDen) * (eff.redline - eff.idle);
    this.rpm += (rpmTarget - this.rpm) * Math.min(1, dt * 7);
    const rpmRatio = Math.max(0, Math.min(1.15, (this.rpm - eff.idle) / (eff.redline - eff.idle)));

    // ---- torque curve
    const torque =
      rpmRatio > 1.0 ? 0.3 : 0.6 + 0.4 * Math.sin(Math.min(1, rpmRatio) * Math.PI * 0.8);

    // ---- longitudinal forces
    const throttle = Math.max(0, Math.min(1, input.throttle));
    const brakeIn = Math.max(0, Math.min(1, input.brake));
    const reverse = this.gear === -1;
    // automatic cars use the brake pedal as the reverse pedal at a standstill
    const reverseThrottle = ctx.transmission === "auto" ? brakeIn : throttle;
    let drive = 0;
    if (this.shiftTimer <= 0 && onGround) {
      const topFac = 1 - Math.min(0.97, Math.pow(Math.abs(this.vLong) / eff.topSpeedMs, 2.2));
      drive = reverse
        ? -reverseThrottle * eff.engineAccel * mass * 0.4 * torque * Math.max(0, topFac)
        : throttle * eff.engineAccel * mass * torque * Math.max(0, topFac);
    }
    if (this.airborne) {
      drive *= 0.15;
      this.yawRate *= 1 - Math.min(1, dt * 0.8);
    }

    let F_long = drive;
    // in an automatic, pressing the gas while reversing brakes the car first
    const braking = reverse ? (ctx.transmission === "manual" ? brakeIn : throttle) : brakeIn;
    if (braking > 0.05) {
      F_long += -Math.sign(this.vLong) * braking * eff.brakeDecel * mass;
    }
    if (input.handbrake) {
      F_long += -Math.sign(this.vLong) * eff.brakeDecel * 0.5 * mass;
    }
    // drag + rolling resistance (loose surfaces and water sap speed)
    const surfaceDrag =
      ground.surface === "water" ? 14 : ground.surface === "grass" ? 1.55 : ground.surface === "dirt" ? 1.3 : 1;
    F_long +=
      -0.42 * surfaceDrag * this.vLong * Math.abs(this.vLong) -
      0.014 * surfaceDrag * mass * g * Math.sign(this.vLong);
    if (ground.surface === "water") F_long *= 0.45;
    // engine braking
    if (throttle < 0.05 && !this.airborne) F_long += -Math.sign(this.vLong) * 0.045 * mass * torque;

    // ---- weight transfer
    const staticF = mass * g * (b / L);
    const staticR = mass * g * (a / L);
    const hCoG = 0.52;
    const longAccel = F_long / mass;
    let FzF = staticF - mass * longAccel * (hCoG / L);
    let FzR = staticR + mass * longAccel * (hCoG / L);
    FzF = Math.max(staticF * 0.2, FzF);
    FzR = Math.max(staticR * 0.2, FzR);

    // ---- steering
    const maxSteer = eff.steerRad / (1 + speedAbs * 0.052);
    const targetSteer = Math.max(-1, Math.min(1, input.steer)) * maxSteer;
    const steerRate = 3.6 + 2.2 * Math.min(1, speedAbs / 10);
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * steerRate);

    // ---- lateral tyre forces (friction-limited model)
    const drift = eff.drift;
    let muF = eff.grip * surfGrip;
    let muR = eff.grip * surfGrip * (1 - 0.38 * Math.min(1.2, drift));
    if (input.handbrake) muR *= 0.42;
    if (this.damage > 0.3) muF *= 1 - (this.damage - 0.3) * 0.12;

    const vRef = Math.max(2.6, speedAbs);
    const alphaF = Math.atan2(this.vLat + a * this.yawRate, vRef) - this.steerAngle;
    const alphaR = Math.atan2(this.vLat - b * this.yawRate, vRef);
    const peak = 0.155;
    const forceScale = onGround ? Math.min(1, speedAbs / 1.6) : 0.05;
    const FyF = -muF * FzF * Math.max(-1, Math.min(1, alphaF / peak)) * forceScale;
    const FyR = -muR * FzR * Math.max(-1, Math.min(1, alphaR / peak)) * forceScale;

    // ---- integrate linear + yaw motion
    this.vLong += (F_long / mass) * dt;
    this.vLat += ((FyF + FyR) / mass) * dt;
    // prevent the brake from pushing the car backwards (but never when reversing)
    if (!reverse && brakeIn > 0.05 && Math.sign(this.vLong) !== 0 && Math.abs(this.vLong) < 0.25) {
      this.vLong *= 0.5;
    }
    const Iz = mass * (a * a + b * b) / 3 + 120;
    const yawTorque = a * FyF * Math.cos(this.steerAngle) - b * FyR;
    this.yawRate += (yawTorque / Iz) * dt;
    this.yawRate *= 1 - Math.min(0.5, dt * (0.45 + 0.9 * (1 / Math.max(6, speedAbs))));
    this.yaw += this.yawRate * dt;

    this.vx = this.vLong * sinY + this.vLat * cosY;
    this.vz = this.vLong * cosY - this.vLat * sinY;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // ---- world bounds
    const limit = WORLD_HALF - 60;
    if (Math.abs(this.x) > limit) {
      this.x = Math.sign(this.x) * limit;
      this.vx *= -0.2;
    }
    if (Math.abs(this.z) > limit) {
      this.z = Math.sign(this.z) * limit;
      this.vz *= -0.2;
    }

    // ---- walls
    this.resolveWalls(ctx);

    // ---- slip for audio / smoke
    const latSlip = Math.abs(this.vLat) / Math.max(4, speedAbs);
    this.slip = onGround ? Math.min(1, latSlip * 1.6 + (input.handbrake ? 0.35 : 0)) : 0;
    this.wheelSpin += (this.vLong / this.visual.wheelRadius) * dt;
    if (this.damage > 0.55) this.damage = 0.55;

    // ---- visual body attitude
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rgtX = Math.cos(this.yaw);
    const rgtZ = -Math.sin(this.yaw);
    const half = L * 0.5;
    const frontY = groundAt(this.x + fwdX * half, this.z + fwdZ * half, this.y).y;
    const rearY = groundAt(this.x - fwdX * half, this.z - fwdZ * half, this.y).y;
    const rightY = groundAt(this.x + rgtX * (this.spec.track * 0.5), this.z + rgtZ * (this.spec.track * 0.5), this.y).y;
    const leftY = groundAt(this.x - rgtX * (this.spec.track * 0.5), this.z - rgtZ * (this.spec.track * 0.5), this.y).y;
    const terrainPitch = -Math.atan2(frontY - rearY, L);
    const terrainRoll = Math.atan2(rightY - leftY, this.spec.track);
    const accel = longAccel;
    const latAccel = (FyF + FyR) / mass;
    const suspensionPitch = Math.max(-0.075, Math.min(0.075, -accel * 0.008)) / eff.rollStiffness;
    const suspensionRoll =
      Math.max(-0.1, Math.min(0.1, latAccel * 0.011)) / eff.rollStiffness;
    this.visPitchTarget = terrainPitch + suspensionPitch;
    this.visRollTarget = terrainRoll + suspensionRoll;
    this.bodyY = this.airborne ? 0 : 0;
  }

  private resolveWalls(ctx: CarStepContext) {
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const radius = this.spec.wid * 0.5;
    const offsets = [this.spec.len * 0.3, 0, -this.spec.len * 0.3];
    let worst = 0;
    for (const off of offsets) {
      const cx = this.x + fwdX * off;
      const cz = this.z + fwdZ * off;
      const boxes = boxesNear(cx, cz);
      for (const box of boxes) {
        if (this.y + 1.6 < box.y0 || this.y + 0.25 > box.y1) continue;
        const nx = Math.max(box.x0, Math.min(cx, box.x1));
        const nz = Math.max(box.z0, Math.min(cz, box.z1));
        let dx = cx - nx;
        let dz = cz - nz;
        const dist = Math.hypot(dx, dz);
        if (dist > radius) continue;
        if (dist < 1e-4) {
          const left = cx - box.x0;
          const right = box.x1 - cx;
          const top = cz - box.z0;
          const bottom = box.z1 - cz;
          const m = Math.min(left, right, top, bottom);
          if (m === left) {
            dx = -radius;
            dz = 0;
          } else if (m === right) {
            dx = radius;
            dz = 0;
          } else if (m === top) {
            dx = 0;
            dz = -radius;
          } else {
            dx = 0;
            dz = radius;
          }
        } else {
          const k = radius / dist;
          dx *= k;
          dz *= k;
        }
        this.x += dx;
        this.z += dz;
        const len = Math.hypot(dx, dz) || 1;
        const nxx = dx / len;
        const nzz = dz / len;
        const vn = this.vx * nxx + this.vz * nzz;
        if (vn < 0) {
          const j = -(1 + 0.18) * vn;
          this.vx += j * nxx;
          this.vz += j * nzz;
          // scrub some speed along the wall
          this.vx *= 0.94;
          this.vz *= 0.94;
          worst = Math.max(worst, -vn);
        }
      }
    }
    if (worst > 0.6) {
      this.lastImpact = worst;
      this.damage = Math.min(0.55, this.damage + Math.min(0.02, worst * 0.004));
      ctx.onImpact?.(Math.min(1, worst / 22), "wall");
    }
  }

  /** push simulation state into the three.js objects */
  syncTransform() {
    this.visual.group.position.set(this.x, this.y + this.bodyY, this.z);
    this.visual.group.rotation.set(0, this.yaw, 0);
  }

  updateVisual(dt: number, cameraMode: string, braking: boolean, headlightsOn: boolean) {
    const k = Math.min(1, dt * 8);
    this.visPitch += (this.visPitchTarget - this.visPitch) * k;
    this.visRoll += (this.visRollTarget - this.visRoll) * k;
    this.syncTransform();
    this.visual.shell.rotation.set(this.visPitch, 0, this.visRoll);
    // slight squat / dive
    this.visual.shell.position.y = -Math.min(0.035, Math.max(-0.035, this.damage * 0.02));

    for (const w of this.visual.wheels) {
      const isFront = this.visual.frontWheels.includes(w);
      w.rotation.order = "YXZ";
      w.rotation.x = this.wheelSpin;
      w.rotation.y = isFront ? this.steerAngle : 0;
      w.rotation.z = 0;
    }
    if (this.visual.steering) {
      this.visual.steering.rotation.z = this.steerAngle * 2.4;
      this.visual.steering.rotation.y = 0;
    }
    // lights
    const brakeOn = braking || (this.gear === -1 && Math.abs(this.vLong) < 0.5);
    for (const m of this.visual.brakeLights) {
      m.emissiveIntensity = brakeOn ? 2.6 : 0.5;
    }
    for (const m of this.visual.headLights) {
      m.emissiveIntensity = headlightsOn ? 2.4 : 0.35;
    }
    // damage: slightly dull paint, subtle, never destroyed
    const dmg = this.damage;
    const baseRough = this.cust.paintFinish === "matte" ? 0.82 : this.cust.paintFinish === "gloss" ? 0.26 : 0.34;
    this.visual.paint.roughness = Math.min(0.95, baseRough + dmg * 0.45);
    this.visual.paint.color.set(this.cust.paint);
    if (dmg > 0.01) {
      this.visual.shell.position.z = -dmg * 0.05;
      this.visual.shell.rotation.z = this.visRoll + dmg * 0.012;
    } else {
      this.visual.shell.position.z = 0;
    }
    // cockpit / hood camera: hide the outer shell so the interior is visible
    const hideShell = cameraMode === "cockpit";
    this.visual.interior.visible = hideShell;
    for (const child of this.visual.shell.children) {
      if (child === this.visual.interior) continue;
      child.visible = !hideShell;
    }
  }
}


