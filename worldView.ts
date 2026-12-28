import * as THREE from "three";
import {
  CITY,
  RAMP_END_ANGLE,
  RAMP_END_R,
  TOWER,
  WATER_Y,
  WORLD_HALF,
  getWorld,
  rampPointAt,
  terrainHeight,
  type Road,
} from "@/lib/world";
import type { GraphicsQuality } from "@/lib/settings";
import { QUALITY_PRESETS } from "@/lib/settings";
import {
  cloudTexture,
  concreteTexture,
  dirtRoadTexture,
  facadeTextures,
  groundTexture,
  roadTexture,
} from "./textures";

type Vec3 = [number, number, number];

class Builder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  private pushVert(p: Vec3, n: Vec3, u: number, v: number, c: Vec3) {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.col.push(c[0], c[1], c[2]);
    return this.pos.length / 3 - 1;
  }

  /** adds a quad, flipping the winding if needed so the normal faces `out` */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, uvs: number[], color: Vec3, out?: Vec3) {
    let p1 = a;
    let p2 = b;
    let p3 = c;
    let p4 = d;
    let u = uvs;
    let n = computeNormal(p1, p2, p4);
    if (out) {
      const dot = n[0] * out[0] + n[1] * out[1] + n[2] * out[2];
      if (dot < 0) {
        p1 = d;
        p2 = c;
        p3 = b;
        p4 = a;
        u = [uvs[6], uvs[7], uvs[4], uvs[5], uvs[2], uvs[3], uvs[0], uvs[1]];
        n = computeNormal(p1, p2, p4);
      }
    }
    const i0 = this.pushVert(p1, n, u[0], u[1], color);
    const i1 = this.pushVert(p2, n, u[2], u[3], color);
    const i2 = this.pushVert(p3, n, u[4], u[5], color);
    const i3 = this.pushVert(p4, n, u[6], u[7], color);
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }

  build(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

function computeNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

function box(b: Builder, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: Vec3, tile = 4) {
  const w = x1 - x0;
  const h = y1 - y0;
  const d = z1 - z0;
  const u = (a: number, bb: number) => [0, 0, a / tile, 0, a / tile, bb / tile, 0, bb / tile];
  b.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], u(w, h), color, [0, 0, 1]);
  b.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], u(w, h), color, [0, 0, -1]);
  b.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], u(d, h), color, [1, 0, 0]);
  b.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], u(d, h), color, [-1, 0, 0]);
  b.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], u(w, d), color, [0, 1, 0]);
  b.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], u(w, d), color, [0, -1, 0]);
}

const WHITE: Vec3 = [1, 1, 1];

/* ------------------------------------------------------------------ sky */

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const skyFrag = /* glsl */ `
uniform vec3 topColor;
uniform vec3 bottomColor;
uniform vec3 sunDir;
uniform vec3 sunColor;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = mix(bottomColor, topColor, pow(h, 0.72));
  float sd = max(dot(d, normalize(sunDir)), 0.0);
  col += sunColor * (pow(sd, 600.0) * 3.0 + pow(sd, 14.0) * 0.28);
  gl_FragColor = vec4(col, 1.0);
}`;

export interface EnvironmentHandle {
  root: THREE.Group;
  sun: THREE.DirectionalLight;
  sky: THREE.Mesh;
  update: (opts: {
    timeOfDay: number;
    rain: boolean;
    cameraPos: THREE.Vector3;
    sunTarget: THREE.Vector3;
    dt: number;
  }) => void;
  setQuality: (q: GraphicsQuality) => void;
  dispose: () => void;
}

export function buildEnvironment(
  scene: THREE.Scene,
  quality: GraphicsQuality,
  renderer: THREE.WebGLRenderer,
): EnvironmentHandle {
  const world = getWorld();
  let activeQuality = quality;
  let preset = QUALITY_PRESETS[quality];
  const root = new THREE.Group();
  root.name = "world";
  scene.add(root);

  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  /* --------------------------------------------------------------- sky */
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x2f6fb5) },
    bottomColor: { value: new THREE.Color(0xbcd7ea) },
    sunDir: { value: new THREE.Vector3(0.4, 0.8, -0.3) },
    sunColor: { value: new THREE.Color(0xfff2d0) },
  };
  const skyMat = track(
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  const skyGeo = track(new THREE.SphereGeometry(3600, 32, 16));
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.frustumCulled = false;
  root.add(sky);

  // clouds
  const cloudTex = track(cloudTexture());
  const cloudMat = track(
    new THREE.MeshBasicMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      fog: false,
      color: 0xffffff,
    }),
  );
  const cloudGeo = track(new THREE.PlaneGeometry(5200, 5200));
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);
  clouds.rotation.x = -Math.PI / 2;
  clouds.position.y = 780;
  clouds.frustumCulled = false;
  root.add(clouds);

  /* ------------------------------------------------------------- lights */
  const hemi = new THREE.HemisphereLight(0x9fc4e8, 0x4a4a34, 0.9);
  root.add(hemi);
  const ambient = new THREE.AmbientLight(0xffffff, 0.35);
  root.add(ambient);
  const sun = new THREE.DirectionalLight(0xfff3df, 2.4);
  sun.castShadow = preset.shadows;
  sun.shadow.mapSize.set(preset.shadowMap, preset.shadowMap);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 260;
  sun.shadow.camera.left = -60;
  sun.shadow.camera.right = 60;
  sun.shadow.camera.top = 60;
  sun.shadow.camera.bottom = -60;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.03;
  sun.shadow.camera.updateProjectionMatrix();
  root.add(sun);
  root.add(sun.target);

  /* ------------------------------------------------------------ terrain */
  let terrainGeo = track(buildTerrainGeometry(quality));
  const groundTex = track(groundTexture());
  const terrainMat = track(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: groundTex,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  terrain.frustumCulled = false;
  root.add(terrain);

  /* ------------------------------------------------------------- water */
  const waterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1d4a66,
      metalness: 0.82,
      roughness: 0.11,
      transparent: true,
      opacity: 0.92,
      envMapIntensity: 1.4,
    }),
  );
  const waterGeo = track(new THREE.PlaneGeometry(5900, 5900, 1, 1));
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  root.add(water);

  /* ------------------------------------------------------- city ground */
  const concreteTex = track(concreteTexture());
  concreteTex.repeat.set(1, 1);
  const cityBuilder = new Builder();
  const cx0 = CITY.x0;
  const cx1 = CITY.x1;
  const cz0 = CITY.z0;
  const cz1 = CITY.z1;
  cityBuilder.quad(
    [cx0, 0.02, cz1],
    [cx1, 0.02, cz1],
    [cx1, 0.02, cz0],
    [cx0, 0.02, cz0],
    [cx0 / 12, cz1 / 12, cx1 / 12, cz1 / 12, cx1 / 12, cz0 / 12, cx0 / 12, cz0 / 12],
    WHITE,
    [0, 1, 0],
  );
  const cityGround = new THREE.Mesh(track(cityBuilder.build()!), track(
    new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.92, metalness: 0.02 }),
  ));
  cityGround.receiveShadow = true;
  root.add(cityGround);

  // park grass patches
  const parkBuilder = new Builder();
  for (const b of world.blocks) {
    if (b.kind !== 3) continue;
    parkBuilder.quad(
      [b.x0, 0.05, b.z1],
      [b.x1, 0.05, b.z1],
      [b.x1, 0.05, b.z0],
      [b.x0, 0.05, b.z0],
      [b.x0 / 9, b.z1 / 9, b.x1 / 9, b.z1 / 9, b.x1 / 9, b.z0 / 9, b.x0 / 9, b.z0 / 9],
      [0.55, 0.78, 0.42],
      [0, 1, 0],
    );
  }
  const parkGeo = parkBuilder.build();
  if (parkGeo) {
    const parkMesh = new THREE.Mesh(parkGeo, track(new THREE.MeshStandardMaterial({ map: groundTex, vertexColors: true, roughness: 0.95 })));
    parkMesh.receiveShadow = true;
    root.add(parkMesh);
  }

  /* ------------------------------------------------------------- roads */
  const asphaltBuilder = new Builder();
  const dirtBuilder = new Builder();
  for (const road of world.roads) {
    addRoadRibbon(road, road.kind === "dirt" ? dirtBuilder : asphaltBuilder);
  }
  const roadTex = track(roadTexture());
  const dirtTex = track(dirtRoadTexture());
  const asphaltGeo = asphaltBuilder.build();
  if (asphaltGeo) {
    const mesh = new THREE.Mesh(
      asphaltGeo,
      track(new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.82, metalness: 0.05 })),
    );
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  const dirtGeo = dirtBuilder.build();
  if (dirtGeo) {
    const mesh = new THREE.Mesh(
      dirtGeo,
      track(new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 0.98 })),
    );
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  /* ---------------------------------------------------------- buildings */
  const facadeSets = [0, 1, 2].map((k) => facadeTextures(k as 0 | 1 | 2));
  facadeSets.forEach((s) => {
    track(s.map);
    track(s.emissiveMap);
    s.map.wrapS = s.map.wrapT = THREE.RepeatWrapping;
    s.emissiveMap.wrapS = s.emissiveMap.wrapT = THREE.RepeatWrapping;
  });
  const facadeMats = facadeSets.map((s) =>
    track(
      new THREE.MeshStandardMaterial({
        map: s.map,
        emissiveMap: s.emissiveMap,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0,
        vertexColors: true,
        roughness: 0.74,
        metalness: 0.12,
      }),
    ),
  );
  const roofBuilder = new Builder();
  const facadeBuilders = [new Builder(), new Builder(), new Builder()];
  for (const b of world.buildings) {
    const builder = facadeBuilders[b.kind];
    const x0 = b.x - b.w / 2;
    const x1 = b.x + b.w / 2;
    const z0 = b.z - b.d / 2;
    const z1 = b.z + b.d / 2;
    const y0 = b.y;
    const y1 = b.y + b.h;
    const tint = 0.72 + b.color * 0.32;
    const col: Vec3 = [tint, tint, tint * (0.96 + (b.kind === 0 ? 0.06 : 0))];
    const tileU = b.w / 6;
    const tileV = b.h / 6;
    const tileD = b.d / 6;
    const wallUv = (u: number, v: number): number[] => [0, 0, u, 0, u, v, 0, v];
    builder.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], wallUv(tileU, tileV), col, [0, 0, 1]);
    builder.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], wallUv(tileU, tileV), col, [0, 0, -1]);
    builder.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], wallUv(tileD, tileV), col, [1, 0, 0]);
    builder.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], wallUv(tileD, tileV), col, [-1, 0, 0]);
    // roof
    roofBuilder.quad(
      [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0],
      [0, 0, b.w / 6, 0, b.w / 6, b.d / 6, 0, b.d / 6],
      [0.55, 0.55, 0.56],
      [0, 1, 0],
    );
  }
  facadeBuilders.forEach((builder, i) => {
    const g = builder.build();
    if (!g) return;
    const mesh = new THREE.Mesh(g, facadeMats[i]);
    mesh.castShadow = preset.shadows;
    mesh.receiveShadow = false;
    root.add(mesh);
  });
  const roofGeo = roofBuilder.build();
  if (roofGeo) {
    const roofMat = track(
      new THREE.MeshStandardMaterial({
        map: concreteTex,
        vertexColors: true,
        roughness: 0.88,
      }),
    );
    const mesh = new THREE.Mesh(roofGeo, roofMat);
    mesh.castShadow = false;
    root.add(mesh);
  }

  /* ------------------------------------------------------------ trees */
  const treePositions = world.trees.filter((_, i) => {
    if (preset.trees >= 1) return true;
    return i % 10 < Math.round(preset.trees * 10);
  });
  const trunkGeo = track(new THREE.CylinderGeometry(0.16, 0.3, 3.2, 6));
  trunkGeo.translate(0, 1.6, 0);
  const leafGeo = track(new THREE.IcosahedronGeometry(1.7, 0));
  leafGeo.translate(0, 4.3, 0);
  const coneGeo = track(new THREE.ConeGeometry(1.5, 5.4, 7));
  coneGeo.translate(0, 4.6, 0);
  const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 0.95 }));
  const leafMat = track(new THREE.MeshStandardMaterial({ color: 0x3f6b32, roughness: 0.9 }));
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
  const leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, treePositions.length);
  const coneMesh = new THREE.InstancedMesh(coneGeo, leafMat, treePositions.length);
  const dummy = new THREE.Object3D();
  let broad = 0;
  let conif = 0;
  const leafColor = new THREE.Color();
  treePositions.forEach((t, i) => {
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, (i * 2.399) % (Math.PI * 2), 0);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);
    leafColor.setHSL(0.26 + ((i % 7) - 3) * 0.008, 0.36 + (i % 5) * 0.02, 0.2 + (i % 3) * 0.03);
    if (t.kind === 0) {
      leafMesh.setMatrixAt(broad, dummy.matrix);
      leafMesh.setColorAt(broad, leafColor);
      broad++;
    } else {
      coneMesh.setMatrixAt(conif, dummy.matrix);
      coneMesh.setColorAt(conif, leafColor);
      conif++;
    }
  });
  trunkMesh.count = treePositions.length;
  leafMesh.count = broad;
  coneMesh.count = conif;
  for (const m of [trunkMesh, leafMesh, coneMesh]) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.castShadow = preset.shadows;
    m.frustumCulled = false;
    root.add(m);
  }

  /* ------------------------------------------------------ street lights */
  const poleBuilder = new Builder();
  const lampBuilder = new Builder();
  let lightCount = 0;
  for (const road of world.roads) {
    if (road.kind !== "city" && road.kind !== "avenue") continue;
    const step = 46;
    let acc = 0;
    for (let i = 1; i < road.pts.length - 1; i++) {
      const p = road.pts[i];
      const q = road.pts[i + 1];
      const seg = Math.hypot(q.x - p.x, q.z - p.z);
      acc += seg;
      if (acc < step) continue;
      acc = 0;
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const len = Math.hypot(dx, dz) || 1;
      const px = -dz / len;
      const pz = dx / len;
      const side = lightCount % 2 === 0 ? 1 : -1;
      const lx = p.x + px * side * (road.width / 2 + 1.2);
      const lz = p.z + pz * side * (road.width / 2 + 1.2);
      const base = p.y;
      box(poleBuilder, lx - 0.09, base, lz - 0.09, lx + 0.09, base + 8, lz + 0.09, [0.32, 0.34, 0.37], 2);
      box(
        lampBuilder,
        lx - px * side * 0.9 - 0.28,
        base + 7.8,
        lz - pz * side * 0.9 - 0.28,
        lx - px * side * 0.9 + 0.28,
        base + 8.05,
        lz - pz * side * 0.9 + 0.28,
        [1, 0.96, 0.82],
        2,
      );
      lightCount++;
    }
  }
  const poleGeo = poleBuilder.build();
  if (poleGeo) {
    const mesh = new THREE.Mesh(poleGeo, track(new THREE.MeshStandardMaterial({ map: concreteTex, vertexColors: true, roughness: 0.8, metalness: 0.3 })));
    root.add(mesh);
  }
  const lampGeo = lampBuilder.build();
  const lampMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3a3a34,
      emissive: new THREE.Color(0xffe9b0),
      emissiveIntensity: 0,
      roughness: 0.4,
    }),
  );
  if (lampGeo) root.add(new THREE.Mesh(lampGeo, lampMat));

  /* ---------------------------------------------------- tower + ramp */
  const towerRoot = new THREE.Group();
  root.add(towerRoot);
  buildTower(towerRoot, track, facadeSets[0]);

  /* ------------------------------------------------------- garages */
  const garageBuilder = new Builder();
  const garageLamp = new Builder();
  for (const f of world.floors) {
    const y = f.kind === "flat" ? f.y0 : (f.y0 + f.y1) / 2;
    if (f.kind === "flat") {
      // floor slab, ceiling and walls around the room
      box(garageBuilder, f.x0 - 0.5, y - 0.5, f.z0 - 0.5, f.x1 + 0.5, y, f.z1 + 0.5, [0.42, 0.43, 0.45], 5);
      const ceilY = y + 3.6;
      box(garageBuilder, f.x0 - 0.6, ceilY, f.z0 - 0.6, f.x1 + 0.6, ceilY + 0.36, f.z1 + 0.6, [0.3, 0.31, 0.33], 5);
      box(garageBuilder, f.x0 - 0.5, y - 0.4, f.z0 - 0.5, f.x0, ceilY, f.z1 + 0.5, [0.36, 0.37, 0.39], 5);
      box(garageBuilder, f.x1, y - 0.4, f.z0 - 0.5, f.x1 + 0.5, ceilY, f.z1 + 0.5, [0.36, 0.37, 0.39], 5);
      box(garageBuilder, f.x0 - 0.5, y - 0.4, f.z1, f.x1 + 0.5, ceilY, f.z1 + 0.5, [0.36, 0.37, 0.39], 5);
      // ceiling lights
      for (let i = 0; i < 3; i++) {
        const lx = f.x0 + ((i + 0.5) / 3) * (f.x1 - f.x0);
        box(garageLamp, lx - 1.4, ceilY - 0.16, f.z0 + 4, lx + 1.4, ceilY - 0.02, f.z1 - 4, [1, 0.95, 0.8], 3);
      }
    } else {
      // ramp slab + side walls
      const steps = 14;
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps;
        const t1 = (i + 1) / steps;
        const z0 = f.z0 + (f.z1 - f.z0) * t0;
        const z1 = f.z0 + (f.z1 - f.z0) * t1;
        const y0 = f.y0 + (f.y1 - f.y0) * t0;
        const y1 = f.y0 + (f.y1 - f.y0) * t1;
        garageBuilder.quad(
          [f.x0, y1, z1], [f.x1, y1, z1], [f.x1, y0, z0], [f.x0, y0, z0],
          [0, 0, 1, 0, 1, 1, 0, 1],
          [0.4, 0.41, 0.43],
          [0, 1, 0],
        );
        box(garageBuilder, f.x0 - 0.5, y0 - 0.5, z0, f.x0, y0 + 2.4, z1, [0.36, 0.37, 0.39], 5);
        box(garageBuilder, f.x1, y0 - 0.5, z0, f.x1 + 0.5, y0 + 2.4, z1, [0.36, 0.37, 0.39], 5);
      }
    }
  }
  const garageGeo = garageBuilder.build();
  if (garageGeo) {
    root.add(new THREE.Mesh(garageGeo, track(new THREE.MeshStandardMaterial({ map: concreteTex, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }))));
  }
  const garageLampMat = track(
    new THREE.MeshStandardMaterial({ color: 0x2a2a26, emissive: new THREE.Color(0xffeec2), emissiveIntensity: 1.2 }),
  );
  const garageLampGeo = garageLamp.build();
  if (garageLampGeo) root.add(new THREE.Mesh(garageLampGeo, garageLampMat));

  /* -------------------------------------------------------------- rain */
  const rainCount = preset.rain ? 2600 : 0;
  let rain: THREE.Points | null = null;
  if (rainCount > 0) {
    const positions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 70;
      positions[i * 3 + 1] = Math.random() * 32;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = track(
      new THREE.PointsMaterial({
        color: 0xb9d4ef,
        size: 0.14,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        fog: false,
      }),
    );
    rain = new THREE.Points(geo, mat);
    rain.frustumCulled = false;
    rain.visible = false;
    root.add(rain);
  }

  /* ------------------------------------------------------------ update */
  const day = new THREE.Color(0x2f6fb5);
  const dayBottom = new THREE.Color(0xbcd7ea);
  const dusk = new THREE.Color(0x1d2a4a);
  const duskBottom = new THREE.Color(0xf08a4b);
  const night = new THREE.Color(0x05070f);
  const nightBottom = new THREE.Color(0x121d33);
  const tmpTop = new THREE.Color();
  const tmpBottom = new THREE.Color();
  const sunWarm = new THREE.Color(0xffb066);
  const sunWhite = new THREE.Color(0xfff6e6);
  const fogColor = new THREE.Color();
  let envTime = 0;

  const update: EnvironmentHandle["update"] = ({ timeOfDay, rain: rainOn, cameraPos, sunTarget, dt }) => {
    envTime += dt;
    const t = ((timeOfDay % 1) + 1) % 1;
    const a = (t - 0.25) * Math.PI * 2;
    const sunDir = new THREE.Vector3(Math.cos(a) * 0.85, Math.sin(a), -0.35).normalize();
    const decl = sunDir.y;
    const dayFactor = THREE.MathUtils.smoothstep(decl, -0.16, 0.24);
    const storm = rainOn ? 0.72 : 1;

    if (decl > 0.3) {
      tmpTop.copy(day);
      tmpBottom.copy(dayBottom);
    } else if (decl > 0) {
      const k = 1 - decl / 0.3;
      tmpTop.copy(day).lerp(dusk, k);
      tmpBottom.copy(dayBottom).lerp(duskBottom, k);
    } else if (decl > -0.28) {
      const k = -decl / 0.28;
      tmpTop.copy(dusk).lerp(night, k);
      tmpBottom.copy(duskBottom).lerp(nightBottom, k);
    } else {
      tmpTop.copy(night);
      tmpBottom.copy(nightBottom);
    }
    tmpTop.multiplyScalar(storm);
    tmpBottom.multiplyScalar(storm);

    skyUniforms.topColor.value.copy(tmpTop);
    skyUniforms.bottomColor.value.copy(tmpBottom);
    skyUniforms.sunDir.value.copy(sunDir);
    skyUniforms.sunColor.value.copy(sunWhite).lerp(sunWarm, 1 - dayFactor).multiplyScalar(0.35 + dayFactor * 0.65);
    sky.position.set(cameraPos.x, 0, cameraPos.z);

    fogColor.copy(tmpBottom).multiplyScalar(0.92);
    if (scene.fog && "color" in scene.fog) {
      (scene.fog as THREE.Fog).color.copy(fogColor);
      (scene.fog as THREE.Fog).near = 60 + (rainOn ? -20 : 0);
      (scene.fog as THREE.Fog).far = preset.drawDistance * (dayFactor * 0.6 + 0.4);
    }
    renderer.setClearColor(fogColor);

    sun.position.set(
      cameraPos.x + sunDir.x * 120,
      cameraPos.y + sunDir.y * 120 + 20,
      cameraPos.z + sunDir.z * 120,
    );
    sun.target.position.copy(sunTarget);
    sun.target.updateMatrixWorld();
    sun.intensity = Math.max(0, decl) * 3.4 * storm;
    sun.color.copy(sunWhite).lerp(sunWarm, 1 - dayFactor);

    hemi.intensity = (0.24 + dayFactor * 1.0) * storm;
    hemi.color.copy(tmpTop).lerp(new THREE.Color(0xffffff), 0.55);
    hemi.groundColor.setRGB(0.22 * dayFactor + 0.03, 0.24 * dayFactor + 0.03, 0.18 * dayFactor + 0.04);
    ambient.intensity = 0.14 + dayFactor * 0.34;

    const nightFactor = 1 - dayFactor;
    for (const m of facadeMats) m.emissiveIntensity = nightFactor * 1.25;
    lampMat.emissiveIntensity = nightFactor * 2.6;
    garageLampMat.emissiveIntensity = 0.7 + nightFactor * 0.8;
    waterMat.color.setRGB(0.05 + 0.07 * dayFactor, 0.16 + 0.16 * dayFactor, 0.24 + 0.2 * dayFactor);

    cloudMat.opacity = 0.12 + dayFactor * 0.4 + (rainOn ? 0.35 : 0);
    cloudMat.color.copy(tmpBottom).lerp(new THREE.Color(0xffffff), 0.35 + dayFactor * 0.4);
    clouds.position.set(cameraPos.x, 780, cameraPos.z);
    cloudTex.offset.set(envTime * 0.0016, envTime * 0.0009);

    if (rain) {
      rain.visible = rainOn;
      if (rainOn) {
        rain.position.set(cameraPos.x, Math.max(0, cameraPos.y), cameraPos.z);
        const pos = rain.geometry.getAttribute("position") as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] -= 26 * dt;
          if (arr[i + 1] < 0) {
            arr[i + 1] = 32;
            arr[i] = (Math.random() - 0.5) * 70;
            arr[i + 2] = (Math.random() - 0.5) * 70;
          }
        }
        pos.needsUpdate = true;
      }
    }
  };

  return {
    root,
    sun,
    sky,
    update,
    setQuality: (nextQuality) => {
      if (nextQuality === activeQuality) return;
      activeQuality = nextQuality;
      preset = QUALITY_PRESETS[nextQuality];
      // Higher graphics settings use a denser terrain mesh; rebuild only when the preset changes.
      const previousGeometry = terrainGeo;
      previousGeometry.dispose();
      const previousIndex = disposables.indexOf(previousGeometry);
      if (previousIndex >= 0) disposables.splice(previousIndex, 1);
      terrainGeo = track(buildTerrainGeometry(nextQuality));
      terrain.geometry = terrainGeo;
      sun.castShadow = preset.shadows;
      sun.shadow.mapSize.set(preset.shadowMap, preset.shadowMap);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.camera.updateProjectionMatrix();
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
      scene.remove(root);
    },
  };
}

/* --------------------------------------------------------- road ribbons */

function addRoadRibbon(road: Road, builder: Builder) {
  const pts = road.pts;
  const half = road.width / 2;
  const yBias = road.id.startsWith("v") ? 0.012 : 0;
  let dist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const l0: Vec3 = [p0.x + nx * half, p0.y + yBias, p0.z + nz * half];
    const r0: Vec3 = [p0.x - nx * half, p0.y + yBias, p0.z - nz * half];
    const l1: Vec3 = [p1.x + nx * half, p1.y + yBias, p1.z + nz * half];
    const r1: Vec3 = [p1.x - nx * half, p1.y + yBias, p1.z - nz * half];
    const v0 = dist / 24;
    const v1 = (dist + len) / 24;
    dist += len;
    builder.quad(l0, l1, r1, r0, [0, v0, 0, v1, 1, v1, 1, v0], WHITE, [0, 1, 0]);
  }
}

/* --------------------------------------------------------------- terrain */

function buildTerrainGeometry(quality: GraphicsQuality): THREE.BufferGeometry {
  const seg = quality === "high" ? 220 : quality === "medium" ? 150 : 96;
  const size = WORLD_HALF * 2;
  const step = size / seg;
  const verts = (seg + 1) * (seg + 1);
  const pos = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const idx: number[] = [];
  const grassA = new THREE.Color(0x50753a);
  const grassB = new THREE.Color(0x6e8f47);
  const rock = new THREE.Color(0x8a8175);
  const sand = new THREE.Color(0xbfae86);
  const c = new THREE.Color();

  for (let j = 0; j <= seg; j++) {
    for (let i = 0; i <= seg; i++) {
      const x = -WORLD_HALF + i * step;
      const z = -WORLD_HALF + j * step;
      const k = j * (seg + 1) + i;
      const h = terrainHeight(x, z);
      pos[k * 3] = x;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = z;
      uv[k * 2] = x / 14;
      uv[k * 2 + 1] = z / 14;

      // colour by height / slope
      const hx = terrainHeight(x + 20, z) - h;
      const hz = terrainHeight(x, z + 20) - h;
      const slope = Math.hypot(hx, hz) / 20;
      const mixv = (Math.sin(x * 0.004) + Math.sin(z * 0.0037) + 2) / 4;
      c.copy(grassA).lerp(grassB, mixv * 0.9);
      if (h < WATER_Y + 1.6) c.lerp(sand, Math.min(1, (WATER_Y + 1.6 - h) / 2.4));
      if (slope > 0.42) c.lerp(rock, Math.min(1, (slope - 0.42) / 0.6));
      if (h > 40) c.lerp(rock, Math.min(1, (h - 40) / 70));
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
    }
  }
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i;
      const b = a + 1;
      const d = a + seg + 1;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/* ----------------------------------------------------------------- tower */

function buildTower(
  root: THREE.Group,
  track: <T extends { dispose: () => void }>(x: T) => T,
  facade: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture },
) {
  const map = facade.map.clone();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(26, 44);
  map.needsUpdate = true;
  const emissiveMap = facade.emissiveMap.clone();
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(26, 44);
  emissiveMap.needsUpdate = true;
  track(map);
  track(emissiveMap);
  const towerMat = track(
    new THREE.MeshStandardMaterial({
      map,
      emissiveMap,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.8,
      roughness: 0.45,
      metalness: 0.35,
    }),
  );
  const coreGeo = track(new THREE.CylinderGeometry(TOWER.coreR, TOWER.coreR * 1.08, TOWER.height, 40, 1, false));
  const core = new THREE.Mesh(coreGeo, towerMat);
  core.position.set(TOWER.x, TOWER.height / 2, TOWER.z);
  core.castShadow = false;
  root.add(core);

  const metal = track(new THREE.MeshStandardMaterial({ color: 0x8f969e, metalness: 0.8, roughness: 0.35 }));
  const deckMat = track(
    new THREE.MeshStandardMaterial({ color: 0x2c2e33, metalness: 0.2, roughness: 0.85, side: THREE.DoubleSide }),
  );
  const deckGeo = track(new THREE.RingGeometry(TOWER.deckInner, TOWER.deckOuter, 56, 1));
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.rotation.x = -Math.PI / 2;
  deck.position.set(TOWER.x, TOWER.deckY, TOWER.z);
  root.add(deck);

  // railings
  const railGeo = track(new THREE.CylinderGeometry(TOWER.deckOuter, TOWER.deckOuter, 1.3, 56, 1, true));
  const rail = new THREE.Mesh(railGeo, metal);
  rail.position.set(TOWER.x, TOWER.deckY + 0.65, TOWER.z);
  root.add(rail);
  const railIn = new THREE.Mesh(
    track(new THREE.CylinderGeometry(TOWER.deckInner, TOWER.deckInner, 1.3, 40, 1, true)),
    metal,
  );
  railIn.position.set(TOWER.x, TOWER.deckY + 0.65, TOWER.z);
  root.add(railIn);

  // spire
  const spire = new THREE.Mesh(track(new THREE.ConeGeometry(7, 46, 12)), metal);
  spire.position.set(TOWER.x, TOWER.height + 20, TOWER.z);
  root.add(spire);
  const beaconMat = track(
    new THREE.MeshStandardMaterial({ color: 0x330000, emissive: new THREE.Color(0xff2b2b), emissiveIntensity: 2 }),
  );
  const beacon = new THREE.Mesh(track(new THREE.SphereGeometry(3.4, 12, 8)), beaconMat);
  beacon.position.set(TOWER.x, TOWER.height + 44, TOWER.z);
  root.add(beacon);

  /* spiral ramp ribbon */
  const samples = 300;
  const rampMat = track(
    new THREE.MeshStandardMaterial({ color: 0x35373c, roughness: 0.86, metalness: 0.12, side: THREE.DoubleSide }),
  );
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const barrierPos: number[] = [];
  const barrierIdx: number[] = [];
  let dist = 0;
  let prev: { x: number; y: number; z: number } | null = null;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = rampPointAt(t);
    const t2 = Math.min(1, t + 1 / samples);
    const t1 = Math.max(0, t - 1 / samples);
    const a = rampPointAt(t1);
    const b = rampPointAt(t2);
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const nx = -dz;
    const nz = dx;
    const half = TOWER.halfW;
    if (prev) dist += Math.hypot(p.x - prev.x, p.z - prev.z);
    prev = p;
    // road surface
    pos.push(p.x + nx * half, p.y, p.z + nz * half);
    pos.push(p.x - nx * half, p.y, p.z - nz * half);
    uv.push(0, dist / 24, 1, dist / 24);
    // barriers (vertical strips at both edges)
    for (const s of [1, -1]) {
      const ex = p.x + nx * half * s;
      const ez = p.z + nz * half * s;
      barrierPos.push(ex, p.y, ez, ex, p.y + 1.25, ez);
    }
    if (i > 0) {
      const a0 = (i - 1) * 2;
      idx.push(a0, a0 + 1, a0 + 2, a0 + 2, a0 + 1, a0 + 3);
      const b0 = (i - 1) * 4;
      barrierIdx.push(b0, b0 + 1, b0 + 4, b0 + 4, b0 + 1, b0 + 5);
      barrierIdx.push(b0 + 2, b0 + 3, b0 + 6, b0 + 6, b0 + 3, b0 + 7);
    }
  }
  const rampGeo = track(new THREE.BufferGeometry());
  rampGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  rampGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  rampGeo.setIndex(idx);
  rampGeo.computeVertexNormals();
  const rampMesh = new THREE.Mesh(rampGeo, rampMat);
  rampMesh.receiveShadow = false;
  root.add(rampMesh);

  const barrierGeo = track(new THREE.BufferGeometry());
  barrierGeo.setAttribute("position", new THREE.Float32BufferAttribute(barrierPos, 3));
  barrierGeo.setIndex(barrierIdx);
  barrierGeo.computeVertexNormals();
  const barrierMat = track(
    new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide }),
  );
  root.add(new THREE.Mesh(barrierGeo, barrierMat));

  // landing pad at the top of the spiral
  {
    const ex = TOWER.x + Math.cos(RAMP_END_ANGLE) * RAMP_END_R;
    const ez = TOWER.z + Math.sin(RAMP_END_ANGLE) * RAMP_END_R;
    const padGeo = track(new THREE.CylinderGeometry(30, 29, 0.6, 36));
    const pad = new THREE.Mesh(padGeo, rampMat);
    pad.position.set(ex, TOWER.deckY - 0.3, ez);
    root.add(pad);
    const rimGeo = track(new THREE.TorusGeometry(29.8, 0.16, 6, 56));
    const rim = new THREE.Mesh(rimGeo, metal);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(ex, TOWER.deckY + 0.16, ez);
    root.add(rim);
  }

  // bridge from ramp end to the deck
  {
    const ang = RAMP_END_ANGLE;
    const dirx = Math.cos(ang);
    const dirz = Math.sin(ang);
    const nx = -dirz;
    const nz = dirx;
    const r0 = TOWER.deckOuter - 4;
    const r1 = RAMP_END_R + 8;
    const half = TOWER.halfW;
    const bpos: number[] = [];
    const bidx: number[] = [];
    const corners: [number, number][] = [
      [r0, 1],
      [r0, -1],
      [r1, 1],
      [r1, -1],
    ];
    for (const [r, s] of corners) {
      bpos.push(TOWER.x + dirx * r + nx * half * s, TOWER.deckY, TOWER.z + dirz * r + nz * half * s);
    }
    bidx.push(0, 1, 2, 2, 1, 3);
    const bg = track(new THREE.BufferGeometry());
    bg.setAttribute("position", new THREE.Float32BufferAttribute(bpos, 3));
    bg.setIndex(bidx);
    bg.computeVertexNormals();
    root.add(new THREE.Mesh(bg, rampMat));
  }

  // support pylons
  const supportBuilder = new Builder();
  for (let i = 0; i <= 24; i++) {
    const p = rampPointAt(i / 24);
    if (p.y < 9) continue;
    box(supportBuilder, p.x - 2.2, 0, p.z - 2.2, p.x + 2.2, p.y - 0.6, p.z + 2.2, [0.42, 0.44, 0.47], 6);
  }
  const supGeo = supportBuilder.build();
  if (supGeo) {
    track(supGeo);
    root.add(
      new THREE.Mesh(
        supGeo,
        track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.2 })),
      ),
    );
  }
}
