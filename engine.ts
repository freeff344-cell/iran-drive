import * as THREE from "three";
import { Car, disposeObject, type CarInput } from "./car";
import { GameAudio } from "./audio";
import { buildEnvironment, type EnvironmentHandle } from "./worldView";
import { Minimap, type MinimapPlayer } from "./minimap";
import { NetClient, type CollisionReport, type NetPlayerState, type SyncResponse } from "./net";
import { SPAWNS, getWorld, groundAt } from "@/lib/world";
import { getVehicle } from "@/lib/vehicles";
import {
  defaultCustomization,
  normalizeCustomization,
  type Customization,
} from "@/lib/customization";
import { QUALITY_PRESETS, type GameSettings } from "@/lib/settings";

export type EngineMode = "showroom" | "drive";

export interface HudRoom {
  code: string;
  mode: "follow" | "hns";
  phase: "lobby" | "hiding" | "seeking" | "ended";
  round: number;
  result: "hiders" | "seekers" | null;
  phaseEndsAt: number;
  playerCount: number;
  hostId: string;
}

export interface HudState {
  speed: number;
  gear: number;
  rpm: number;
  surface: string;
  damage: number;
  fps: number;
  x: number;
  z: number;
  altitude: number;
  role: "seeker" | "hider";
  found: boolean;
  room: HudRoom | null;
  connected: boolean;
  latency: number;
  proximity: number;
  frozen: boolean;
  secretsFound: number;
  cameraMode: string;
}

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  minimapCanvas?: HTMLCanvasElement | null;
  settings: GameSettings;
  vehicleId: string;
  customization: Customization;
  audio: GameAudio;
  onHud: (hud: HudState) => void;
  onToast: (key: string) => void;
  onSecret?: (id: string) => void;
}

interface Remote {
  player: NetPlayerState;
  car: Car;
  tx: number;
  ty: number;
  tz: number;
  tyaw: number;
  vx: number;
  vz: number;
}

const STEP = 1 / 60;
const SYNC_INTERVAL = 0.085;

export class GameEngine {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private canvas: HTMLCanvasElement;
  private audio: GameAudio;
  private opts: EngineOptions;
  settings: GameSettings;
  mode: EngineMode = "showroom";

  car: Car;
  private world: EnvironmentHandle | null = null;
  private worldRoot: THREE.Group | null = null;
  private showroom = new THREE.Group();
  private showroomLights: THREE.Object3D[] = [];
  private envRT: THREE.WebGLRenderTarget | null = null;

  input: CarInput & { tilt: number } = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    tilt: 0,
  };
  private keys = new Set<string>();
  private paused = false;

  private raf = 0;
  private lastTime = 0;
  private acc = 0;
  private frameTime = 1 / 60;
  private fps = 60;
  private hudTimer = 0;
  private secretTimer = 0;
  private timeOfDay = 0.33;
  private timeScale = 1;
  private shake = 0;
  private basePixelRatio = 1;
  private currentPixelRatio = 1;
  private adaptTimer = 0;

  private camPos = new THREE.Vector3(0, 3, -8);
  private camLook = new THREE.Vector3();
  private camInitialised = false;

  private net: NetClient | null = null;
  private netSession = 0;
  private remotes = new Map<string, Remote>();
  private syncTimer = 0;
  private syncInFlight = false;
  private pendingCollision: CollisionReport | null = null;
  private lastPrediction: { cid: string; dvx: number; dvz: number } | null = null;
  private cidCounter = 0;
  private room: HudRoom | null = null;
  private selfRole: "seeker" | "hider" = "hider";
  private selfFound = false;
  private proximity = 0;

  private minimap: Minimap | null = null;
  private discovered = new Set<string>();
  private smoke: THREE.Points | null = null;
  private smokeData: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }[] = [];
  private disposeList: { dispose: () => void }[] = [];

  constructor(opts: EngineOptions) {
    this.opts = opts;
    this.settings = opts.settings;
    this.canvas = opts.canvas;
    this.audio = opts.audio;

    const preset = QUALITY_PRESETS[this.settings.graphics];
    this.renderer = new THREE.WebGLRenderer({
      canvas: opts.canvas,
      antialias: preset.antialias,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = preset.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.basePixelRatio = Math.min(window.devicePixelRatio || 1, preset.pixelRatio);
    this.currentPixelRatio = this.basePixelRatio;
    this.renderer.setPixelRatio(this.currentPixelRatio);

    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 16 / 9, 0.35, 5200);
    this.scene.add(this.showroom);

    this.car = new Car(getVehicle(opts.vehicleId), opts.customization);
    this.scene.add(this.car.group);

    this.buildEnvMap();
    this.buildShowroom();

    if (opts.minimapCanvas) {
      try {
        this.minimap = new Minimap(opts.minimapCanvas);
      } catch {
        this.minimap = null;
      }
    }
    this.buildSmoke();
    this.bindEvents();
    this.resize();
    this.loop(performance.now());
  }

  /* ------------------------------------------------------------- setup */

  private buildEnvMap() {
    const envScene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(60, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 c = mix(vec3(0.34,0.36,0.38), vec3(0.34,0.56,0.92), pow(h, 0.85));
          c += vec3(1.0,0.94,0.82) * pow(max(d.y, 0.0), 22.0) * 2.4;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    envScene.add(new THREE.Mesh(geo, mat));
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const rt = pmrem.fromScene(envScene, 0.03);
    this.envRT = rt;
    this.scene.environment = rt.texture;
    pmrem.dispose();
    geo.dispose();
    mat.dispose();
  }

  private buildShowroom() {
    const floorGeo = new THREE.CylinderGeometry(8.5, 8.9, 0.3, 56);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x11161d,
      metalness: 0.72,
      roughness: 0.28,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.15;
    floor.receiveShadow = true;
    this.showroom.add(floor);
    this.disposeList.push(floorGeo, floorMat);

    const ringGeo = new THREE.TorusGeometry(8.6, 0.045, 8, 96);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x0b1a24,
      emissive: new THREE.Color(0x35d0ff),
      emissiveIntensity: 2.2,
      metalness: 0.6,
      roughness: 0.3,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    this.showroom.add(ring);
    this.disposeList.push(ringGeo, ringMat);

    const hemi = new THREE.HemisphereLight(0x8fb6dd, 0x1a1c22, 0.75);
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(6, 11, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -9;
    key.shadow.camera.right = 9;
    key.shadow.camera.top = 9;
    key.shadow.camera.bottom = -9;
    key.shadow.camera.far = 40;
    key.shadow.bias = -0.001;
    const rim = new THREE.DirectionalLight(0x4fb4ff, 1.5);
    rim.position.set(-7, 4, -8);
    const fill = new THREE.PointLight(0xffd9a0, 26, 22, 2);
    fill.position.set(-4, 3.4, 5);
    this.showroom.add(hemi, key, rim, fill);
    this.showroomLights = [hemi, key, rim, fill];

    const bgGeo = new THREE.CylinderGeometry(34, 34, 22, 32, 1, true);
    const bgMat = new THREE.MeshBasicMaterial({
      color: 0x0b1119,
      side: THREE.BackSide,
      fog: false,
    });
    const bg = new THREE.Mesh(bgGeo, bgMat);
    bg.position.y = 6;
    this.showroom.add(bg);
    this.disposeList.push(bgGeo, bgMat);
  }

  private buildSmoke() {
    const count = 110;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3).fill(-9999);
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,0.9)");
    grad.addColorStop(0.45, "rgba(230,230,230,0.35)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.PointsMaterial({
      map: tex,
      size: 1.5,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      color: 0xe8e8e8,
      sizeAttenuation: true,
    });
    this.smoke = new THREE.Points(geo, mat);
    this.smoke.frustumCulled = false;
    this.smoke.visible = false;
    this.scene.add(this.smoke);
    this.disposeList.push(geo, mat, tex);
    for (let i = 0; i < count; i++) {
      this.smokeData.push({ x: -9999, y: -9999, z: -9999, vx: 0, vy: 0, vz: 0, life: 0 });
    }
  }

  private bindEvents() {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("blur", this.onBlur);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
    this.keys.add(e.code);
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === "KeyR" && this.mode === "drive") this.resetCar();
    if (e.code === "KeyC" && this.mode === "drive") this.cycleCamera();
    if (this.mode === "drive" && (e.code === "KeyQ" || e.code === "ShiftLeft")) this.shift(-1);
    if (this.mode === "drive" && (e.code === "KeyE" || e.code === "ControlLeft")) this.shift(1);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private clearInput() {
    this.keys.clear();
    this.input.throttle = 0;
    this.input.brake = 0;
    this.input.steer = 0;
    this.input.handbrake = false;
    this.input.tilt = 0;
  }

  private onBlur = () => this.clearInput();

  private onResize = () => this.resize();

  resize() {
    const parent = this.canvas.parentElement;
    const w = parent?.clientWidth || window.innerWidth;
    const h = parent?.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.minimap?.resize();
  }

  /* --------------------------------------------------------- public API */

  setSettings(s: GameSettings) {
    const prevQuality = this.settings.graphics;
    this.settings = s;
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    if (s.graphics !== prevQuality) {
      const preset = QUALITY_PRESETS[s.graphics];
      this.basePixelRatio = Math.min(window.devicePixelRatio || 1, preset.pixelRatio);
      this.currentPixelRatio = this.basePixelRatio;
      this.renderer.setPixelRatio(this.currentPixelRatio);
      if (this.world) {
        this.world.sun.castShadow = preset.shadows;
        this.world.setQuality(s.graphics);
      }
      this.renderer.shadowMap.enabled = preset.shadows;
    }
    this.audio.setVolumes({
      master: s.masterVolume,
      engine: s.engineVolume,
      sfx: s.sfxVolume,
    });
  }

  setVehicle(vehicleId: string, cust: Customization) {
    if (vehicleId === this.car.spec.id) {
      this.car.setCustomization(normalizeCustomization(cust, this.car.spec));
      // setCustomization rebuilds the model and detaches the old group.
      // Re-add the replacement group even when the vehicle ID did not change.
      this.scene.add(this.car.group);
      return;
    }
    const spec = getVehicle(vehicleId);
    this.car.setVehicle(spec, normalizeCustomization(cust, spec));
    this.scene.add(this.car.group);
    this.car.reset(0, 0, 0, 0);
  }

  private ensureWorld() {
    if (this.world) return;
    this.audio.start();
    this.world = buildEnvironment(this.scene, this.settings.graphics, this.renderer);
    this.worldRoot = this.world.root;
    this.scene.fog = new THREE.Fog(0xbcd7ea, 60, QUALITY_PRESETS[this.settings.graphics].drawDistance);
  }

  private showroomFraming = { offsetY: 0, radius: 1 };

  /** shift the showroom framing so the car stays visible above UI sheets */
  setShowroomFraming(offsetY: number, radius: number) {
    this.showroomFraming = { offsetY, radius };
  }

  private showroomCamera(t: number) {
    const angle = t * 0.22 + 0.7;
    const f = this.showroomFraming;
    const radius = (6.4 + Math.sin(t * 0.13) * 0.5) * f.radius;
    const height = (1.85 + Math.sin(t * 0.19) * 0.22) * f.radius;
    this.camera.position.set(Math.sin(angle) * radius, height, Math.cos(angle) * radius);
    this.camera.lookAt(0, 0.78 + f.offsetY, 0);
  }

  setMode(mode: EngineMode) {
    this.mode = mode;
    if (mode === "showroom") {
      this.clearInput();
      this.showroom.visible = true;
      this.scene.fog = null;
      this.renderer.setClearColor(0x080c12);
      this.car.reset(0, 0.02, 0, 0);
      this.camInitialised = false;
      if (this.world) this.world.root.visible = false;
      this.audio.idle();
      this.keys.clear();
    } else {
      this.ensureWorld();
      this.showroom.visible = false;
      if (this.world) this.world.root.visible = true;
      this.car.reset(SPAWNS.city.x, 0, SPAWNS.city.z, SPAWNS.city.yaw);
      this.camInitialised = false;
      this.car.group.visible = true;
    }
  }

  /** enter the world (single player or multiplayer) */
  startDrive(opts: { spawn?: { x: number; z: number; yaw: number }; net?: NetClient | null }) {
    // Invalidate any outstanding sync from a previous drive session.
    this.netSession += 1;
    this.syncInFlight = false;
    this.syncTimer = 0;
    this.acc = 0;
    this.clearInput();
    // Clean up any previous remote cars before starting a fresh session.
    for (const remote of this.remotes.values()) {
      this.scene.remove(remote.car.group);
      disposeObject(remote.car.group);
    }
    this.remotes.clear();
    this.setMode("drive");
    const spawn = opts.spawn ?? SPAWNS.city;
    const y = groundAt(spawn.x, spawn.z, 0).y;
    this.car.reset(spawn.x, y, spawn.z, spawn.yaw);
    this.net = opts.net ?? null;
    this.room = null;
    this.selfFound = false;
    this.syncTimer = 0;
    this.pendingCollision = null;
    this.lastPrediction = null;
    this.accumulateTimer = 0;
    void this.audio.start();
  }

  private accumulateTimer = 0;

  stopDrive() {
    // Late HTTP responses from this session must not mutate a later session.
    this.netSession += 1;
    this.syncInFlight = false;
    this.syncTimer = 0;
    this.net = null;
    this.clearInput();
    this.pendingCollision = null;
    this.lastPrediction = null;
    for (const r of this.remotes.values()) {
      this.scene.remove(r.car.group);
      disposeObject(r.car.group);
    }
    this.remotes.clear();
    this.room = null;
    this.paused = false;
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (p) {
      this.clearInput();
      this.audio.idle();
    }
  }

  resetCar() {
    const world = getWorld();
    let bx = SPAWNS.city.x;
    let bz = SPAWNS.city.z;
    let byaw = SPAWNS.city.yaw;
    let bestD = Infinity;
    for (const road of world.roads) {
      for (let i = 0; i < road.pts.length - 1; i++) {
        const p = road.pts[i];
        const q = road.pts[i + 1];
        const d = Math.hypot(p.x - this.car.x, p.z - this.car.z);
        if (d < bestD) {
          bestD = d;
          bx = p.x;
          bz = p.z;
          byaw = Math.atan2(q.x - p.x, q.z - p.z);
        }
      }
    }
    const y = groundAt(bx, bz, 0).y;
    this.car.reset(bx, y, bz, byaw);
    this.camInitialised = false;
    this.opts.onToast("resetCar");
  }

  cycleCamera() {
    const order: GameSettings["camera"][] = ["chase", "near", "hood", "cockpit"];
    const i = order.indexOf(this.settings.camera);
    this.settings = { ...this.settings, camera: order[(i + 1) % order.length] };
    this.opts.onToast(`camera:${this.settings.camera}`);
  }

  shift(dir: number) {
    if (this.settings.transmission !== "manual") return;
    this.car.shift(dir, this.car.eff.shiftTime);
  }

  markSecret(id: string) {
    this.discovered.add(id);
  }

  setMinimapCanvas(canvas: HTMLCanvasElement | null) {
    if (!canvas) {
      this.minimap = null;
      return;
    }
    try {
      this.minimap = new Minimap(canvas);
    } catch {
      this.minimap = null;
    }
  }

  /* ------------------------------------------------------------- frame */

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const dtRaw = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!Number.isFinite(dtRaw) || dtRaw <= 0) return;
    const dt = Math.min(0.05, dtRaw);
    this.frameTime += (dt - this.frameTime) * 0.1;
    this.fps = 1 / Math.max(0.0001, this.frameTime);

    if (this.mode === "showroom") {
      this.showroomCamera(now / 1000);
      this.car.updateVisual(dt, "chase", false, false);
      this.renderer.render(this.scene, this.camera);
      this.adaptResolution(dt);
      return;
    }

    if (!this.paused) {
      this.acc += dt;
      let guard = 0;
      while (this.acc >= STEP && guard < 5) {
        this.stepSim(STEP);
        this.acc -= STEP;
        guard++;
      }
      if (guard >= 5) this.acc = 0;
      this.updateWorld(dt);
      this.updateRemotes(dt);
      this.updateSmoke(dt);
      this.updateCamera(dt);
      this.updateAudio(dt);
      this.updateNet(dt);
      this.checkSecrets(dt);
    }

    this.car.updateVisual(
      dt,
      this.settings.camera,
      this.input.brake > 0.1 || !!this.input.handbrake,
      this.headlightsOn,
    );
    this.renderer.render(this.scene, this.camera);
    this.drawMinimap();
    this.pushHud(dt);
    this.adaptResolution(dt);
  };

  private get headlightsOn() {
    return this.dayFactor < 0.42;
  }

  private dayFactor = 1;

  private updateWorld(dt: number) {
    if (!this.world) return;
    this.timeScale = this.settings.timeOfDay === "dynamic" ? 1 : 0;
    if (this.settings.timeOfDay === "dynamic") {
      this.timeOfDay = (this.timeOfDay + dt / 900) % 1;
    } else if (this.settings.timeOfDay === "day") this.timeOfDay = 0.46;
    else if (this.settings.timeOfDay === "sunset") this.timeOfDay = 0.735;
    else this.timeOfDay = 0.98;

    const t = ((this.timeOfDay % 1) + 1) % 1;
    const a = (t - 0.25) * Math.PI * 2;
    const decl = Math.sin(a);
    this.dayFactor = THREE.MathUtils.smoothstep(decl, -0.16, 0.24);
    this.world.update({
      timeOfDay: t,
      rain: this.settings.weather === "rain",
      cameraPos: this.car.group.position,
      sunTarget: this.car.group.position,
      dt,
    });
  }

  private stepSim(dt: number) {
    const k = this.keys;
    const kbThrottle = k.has("KeyW") || k.has("ArrowUp") ? 1 : 0;
    const kbBrake = k.has("KeyS") || k.has("ArrowDown") ? 1 : 0;
    const kbLeft = k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0;
    const kbRight = k.has("KeyD") || k.has("ArrowRight") ? 1 : 0;
    const kbHand = k.has("Space");

    const touch = this.input;
    const steerButtons = Math.max(-1, Math.min(1, touch.steer + (kbRight - kbLeft)));
    const tilt = this.settings.steeringMode === "tilt" ? this.input.tilt : 0;
    const sens = this.settings.steeringSensitivity;

    const input: CarInput = {
      throttle: Math.max(kbThrottle, touch.throttle),
      brake: Math.max(kbBrake, touch.brake),
      steer: Math.max(-1, Math.min(1, (steerButtons + tilt) * sens)),
      handbrake: kbHand || touch.handbrake,
    };

    if (this.frozen) {
      input.throttle = 0;
      input.brake = 1;
      input.steer = 0;
      input.handbrake = true;
    }

    this.car.step(dt, input, {
      transmission: this.settings.transmission,
      onImpact: (strength, kind) => {
        this.audio.playImpact(strength, kind);
        this.shake = Math.max(this.shake, strength * 0.55);
      },
    });

    // collision prediction against remote cars
    this.predictCollisions();
  }

  private get frozen(): boolean {
    if (!this.room) return false;
    if (this.room.phase === "lobby" || this.room.phase === "ended") return true;
    if (this.room.mode === "hns" && this.selfRole === "seeker" && this.room.phase === "hiding") {
      return true;
    }
    if (this.room.mode === "hns" && this.selfRole === "hider" && this.selfFound) {
      return true;
    }
    return false;
  }

  private updatedCameraModes = ["chase", "near", "hood", "cockpit"];

  private updateCamera(dt: number) {
    const s = this.settings;
    const car = this.car;
    const yaw = car.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const mode = this.updatedCameraModes.includes(s.camera) ? s.camera : "chase";

    if (mode === "hood" || mode === "cockpit") {
      car.visual.group.updateMatrixWorld(true);
      const eye =
        mode === "cockpit"
          ? new THREE.Vector3(...car.visual.cockpitEye)
          : new THREE.Vector3(
              0,
              car.spec.beltline * car.spec.hei * 1.09,
              car.spec.cabin[1] * car.spec.len + 0.62,
            );
      const look =
        mode === "cockpit"
          ? new THREE.Vector3(-0.1, car.spec.beltline * car.spec.hei * 0.98, car.spec.len * 2.2)
          : new THREE.Vector3(0, car.spec.beltline * car.spec.hei * 0.9, car.spec.len * 2.2);
      const worldEye = car.visual.shell.localToWorld(eye.clone());
      const worldLook = car.visual.shell.localToWorld(look.clone());
      this.camera.position.copy(worldEye);
      this.camera.lookAt(worldLook);
      this.camera.fov = s.fov + (mode === "cockpit" ? 6 : 0);
      this.camera.updateProjectionMatrix();
      this.camPos.copy(worldEye);
      this.camInitialised = true;
      return;
    }

    const near = mode === "near";
    const speedFactor = Math.min(0.42, car.speed / 95);
    const dist = s.cameraDistance * (near ? 0.66 : 1) * (1 + speedFactor);
    const height = s.cameraHeight * (near ? 0.88 : 1) + Math.min(0.5, car.speed / 120);
    const targetX = car.x - fx * dist;
    const targetY = car.y + height;
    const targetZ = car.z - fz * dist;

    if (!this.camInitialised) {
      this.camPos.set(targetX, targetY, targetZ);
      this.camInitialised = true;
    } else {
      const k = 1 - Math.exp(-dt * 7.5);
      this.camPos.x += (targetX - this.camPos.x) * k;
      this.camPos.y += (targetY - this.camPos.y) * k;
      this.camPos.z += (targetZ - this.camPos.z) * k;
    }
    const lookX = car.x + fx * 4.5;
    const lookY = car.y + 1.0;
    const lookZ = car.z + fz * 4.5;
    const lk = 1 - Math.exp(-dt * 9);
    this.camLook.x += (lookX - this.camLook.x) * lk;
    this.camLook.y += (lookY - this.camLook.y) * lk;
    this.camLook.z += (lookZ - this.camLook.z) * lk;

    this.camera.position.copy(this.camPos);
    if (this.shake > 0.001 && s.cameraShake) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.6;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.5;
      this.camera.position.z += (Math.random() - 0.5) * this.shake * 0.6;
    }
    this.shake *= 1 - Math.min(1, dt * 5);
    this.camera.lookAt(this.camLook);
    this.camera.fov = s.fov + speedFactor * 12;
    this.camera.updateProjectionMatrix();
  }

  private updateAudio(dt: number) {
    const car = this.car;
    const rpmRatio = (car.rpm - car.eff.idle) / (car.eff.redline - car.eff.idle);
    this.audio.updateEngine(
      rpmRatio,
      Math.max(0, this.input.throttle),
      car.speed / Math.max(1, car.eff.topSpeedMs),
      car.spec.soundFreq,
      car.spec.soundGrowl,
    );
    this.audio.updateTyres(car.airborne ? 0 : car.slip, car.speed);
    void dt;
  }

  private updateSmoke(dt: number) {
    if (!this.smoke) return;
    const car = this.car;
    const active = this.mode === "drive" && !car.airborne && (car.slip > 0.42 || car.damage > 0.5);
    this.smoke.visible = true;
    const pos = this.smoke.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    // emit
    if (active) {
      const fx = Math.sin(car.yaw);
      const fz = Math.cos(car.yaw);
      const rx = Math.cos(car.yaw);
      const rz = -Math.sin(car.yaw);
      let emitted = 0;
      for (let i = 0; i < this.smokeData.length && emitted < 3; i++) {
        const p = this.smokeData[i];
        if (p.life > 0) continue;
        const side = Math.random() > 0.5 ? 1 : -1;
        p.x = car.x - fx * (car.spec.len * 0.42) + rx * side * (car.spec.track * 0.5);
        p.z = car.z - fz * (car.spec.len * 0.42) + rz * side * (car.spec.track * 0.5);
        p.y = car.y + 0.12;
        p.vx = (Math.random() - 0.5) * 1.6 - car.vx * 0.12;
        p.vz = (Math.random() - 0.5) * 1.6 - car.vz * 0.12;
        p.vy = 0.7 + Math.random() * 0.8;
        p.life = 0.9 + Math.random() * 0.6;
        emitted++;
        if (car.damage > 0.5) break;
      }
    }
    for (let i = 0; i < this.smokeData.length; i++) {
      const p = this.smokeData[i];
      if (p.life > 0) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vx *= 1 - dt * 1.2;
        p.vz *= 1 - dt * 1.2;
        arr[i * 3] = p.x;
        arr[i * 3 + 1] = p.life > 0 ? p.y : -9999;
        arr[i * 3 + 2] = p.z;
      } else if (arr[i * 3 + 1] > -9000) {
        arr[i * 3 + 1] = -9999;
      }
    }
    pos.needsUpdate = true;
  }

  private checkSecrets(dt: number) {
    this.secretTimer -= dt;
    if (this.secretTimer > 0) return;
    this.secretTimer = 0.6;
    const world = getWorld();
    for (const s of world.secrets) {
      if (this.discovered.has(s.id)) continue;
      if (Math.hypot(s.x - this.car.x, s.z - this.car.z) < 26) {
        this.discovered.add(s.id);
        this.opts.onSecret?.(s.id);
      }
    }
  }

  /* ----------------------------------------------------------- remotes */

  private ensureRemote(p: NetPlayerState) {
    let r = this.remotes.get(p.id);
    const spec = getVehicle(p.vehicleId);
    const cust = normalizeCustomization(
      { ...defaultCustomization(spec), paint: p.color },
      spec,
    );
    if (r) {
      const appearanceChanged = r.player.vehicleId !== p.vehicleId || r.player.color !== p.color;
      if (appearanceChanged) {
        this.scene.remove(r.car.group);
        r.car.setVehicle(spec, cust);
        this.scene.add(r.car.group);
        r.car.x = p.x;
        r.car.y = p.y;
        r.car.z = p.z;
        r.car.yaw = p.yaw;
        r.car.syncTransform();
      }
      r.player = p;
      r.tx = p.x;
      r.ty = p.y;
      r.tz = p.z;
      r.tyaw = p.yaw;
      r.car.damage = p.damage;
      return;
    }
    const car = new Car(spec, cust);
    car.x = p.x;
    car.y = p.y;
    car.z = p.z;
    car.yaw = p.yaw;
    car.damage = p.damage;
    car.syncTransform();
    this.scene.add(car.group);
    r = { player: p, car, tx: p.x, ty: p.y, tz: p.z, tyaw: p.yaw, vx: 0, vz: 0 };
    this.remotes.set(p.id, r);
  }

  private removeRemote(id: string) {
    const r = this.remotes.get(id);
    if (!r) return;
    this.scene.remove(r.car.group);
    disposeObject(r.car.group);
    this.remotes.delete(id);
  }

  private updateRemotes(dt: number) {
    for (const r of this.remotes.values()) {
      const car = r.car;
      const dx = r.tx - car.x;
      const dz = r.tz - car.z;
      const dy = r.ty - car.y;
      const dist = Math.hypot(dx, dz);
      if (dist > 45 || Math.abs(dy) > 25) {
        // snap instead of dragging the car across the map
        car.x = r.tx;
        car.y = r.ty;
        car.z = r.tz;
        car.yaw = r.tyaw;
      } else {
        const k = 1 - Math.exp(-dt * 11);
        car.x += dx * k;
        car.z += dz * k;
        car.y += dy * (1 - Math.exp(-dt * 8));
        let dyaw = r.tyaw - car.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        car.yaw += dyaw * (1 - Math.exp(-dt * 10));
      }
      const speed = r.player.speed;
      const fx = Math.sin(car.yaw) * speed;
      const fz = Math.cos(car.yaw) * speed;
      r.vx = fx;
      r.vz = fz;
      car.speed = speed;
      car.damage = r.player.damage;
      car.wheelSpin += (speed / Math.max(0.1, car.visual.wheelRadius)) * dt;
      car.slip = 0;
      car.updateVisual(dt, "chase", false, this.headlightsOn);
    }
  }

  private pendingAt = 0;

  private predictCollisions() {
    if (!this.net) return;
    if (this.pendingCollision) {
      // a prediction that the server never acknowledged expires
      if (performance.now() - this.pendingAt > 700) {
        this.pendingCollision = null;
        this.lastPrediction = null;
      } else return;
    }
    const car = this.car;
    for (const r of this.remotes.values()) {
      const other = r.car;
      const dx = other.x - car.x;
      const dz = other.z - car.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 3.4 || dist < 0.001) continue;
      if (Math.abs(other.y - car.y) > 2.2) continue;
      const nx = dx / dist;
      const nz = dz / dist;
      const vRel = (r.vx - car.vx) * nx + (r.vz - car.vz) * nz;
      const closing = vRel < -0.4 || dist < 2.6;
      if (!closing) continue;
      const mA = car.eff.mass;
      const mB = other.eff.mass;
      const j = vRel < -0.3 ? (-(1 + 0.28) * vRel) / (1 / mA + 1 / mB) : 0;
      let dvx = (-j / mA) * nx;
      let dvz = (-j / mA) * nz;
      const mag = Math.hypot(dvx, dvz);
      if (mag > 11) {
        dvx *= 11 / mag;
        dvz *= 11 / mag;
      }
      car.applyDeltaV(dvx, dvz);
      const overlap = Math.max(0, 4.4 - dist);
      const push = Math.min(overlap * 0.5, 1.1);
      car.nudge(-nx * push, -nz * push);
      const cid = `${this.net.playerId}-${++this.cidCounter}-${Math.round(performance.now())}`;
      this.pendingCollision = { cid, otherId: r.player.id, nx, nz };
      this.pendingAt = performance.now();
      this.lastPrediction = { cid, dvx, dvz };
      this.audio.playImpact(Math.min(1, (Math.abs(vRel) + 1) / 18), "car");
      this.shake = Math.max(this.shake, Math.min(0.45, Math.abs(vRel) / 24));
      if (this.cidCounter > 1e6) this.cidCounter = 0;
      break;
    }
  }

  /* ------------------------------------------------------------- net */

  private updateNet(dt: number) {
    if (!this.net) return;
    this.syncTimer -= dt;
    if (this.syncTimer > 0 || this.syncInFlight) return;
    this.syncTimer = SYNC_INTERVAL;
    this.syncInFlight = true;
    const net = this.net;
    const session = this.netSession;
    const car = this.car;
    const collision = this.pendingCollision;
    void net
      .sync(
        {
          x: car.x,
          y: car.y,
          z: car.z,
          yaw: car.yaw,
          speed: car.speed,
          vx: car.vx,
          vz: car.vz,
          damage: car.damage,
          seq: 0,
        },
        collision,
      )
      .then((res) => {
        if (session !== this.netSession || this.net !== net) return;
        if (res) this.handleSync(res);
      })
      .catch(() => {
        // Network errors are reflected by NetClient.connected; keep the game running.
      })
      .finally(() => {
        if (session === this.netSession && this.net === net) this.syncInFlight = false;
      });
  }

  private handleSync(res: SyncResponse) {
    this.room = res.room;
    this.selfRole = res.self.role;
    const wasFound = this.selfFound;
    this.selfFound = res.self.found;
    if (
      !wasFound &&
      this.selfFound &&
      res.room.mode === "hns" &&
      this.selfRole === "hider"
    ) {
      // A found hider stops immediately rather than coasting for several metres.
      this.car.vx = 0;
      this.car.vy = 0;
      this.car.vz = 0;
      this.car.vLong = 0;
      this.car.vLat = 0;
      this.car.yawRate = 0;
      this.car.speed = 0;
      this.clearInput();
    }
    const seen = new Set<string>();
    for (const p of res.players) {
      seen.add(p.id);
      this.ensureRemote(p);
    }
    for (const id of [...this.remotes.keys()]) {
      if (!seen.has(id)) this.removeRemote(id);
    }

    // proximity hint for the seeker (never shown on the minimap)
    if (res.room.mode === "hns" && this.selfRole === "seeker" && res.room.phase === "seeking") {
      let closest = Infinity;
      for (const p of res.players) {
        if (p.role !== "hider" || p.found) continue;
        const d = Math.hypot(p.x - this.car.x, p.z - this.car.z);
        if (d < closest) closest = d;
      }
      this.proximity = Number.isFinite(closest)
        ? Math.max(0, Math.min(1, 1 - (closest - 12) / 150))
        : 0;
    } else {
      this.proximity = 0;
    }

    for (const e of res.events) {
      if (e.type === "collision") {
        const d = e.data as {
          cid: string;
          a: string;
          b: string;
          nx: number;
          nz: number;
          dvA: [number, number];
          dvB: [number, number];
          push: number;
        };
        const myId = this.net?.playerId;
        if (d.a !== myId && d.b !== myId) continue;
        const isA = d.a === myId;
        const dv = isA ? d.dvA : d.dvB;
        const sign = isA ? -1 : 1;
        if (this.lastPrediction && this.lastPrediction.cid === d.cid) {
          this.car.applyDeltaV(dv[0] - this.lastPrediction.dvx, dv[1] - this.lastPrediction.dvz);
          this.lastPrediction = null;
        } else {
          this.car.applyDeltaV(dv[0], dv[1]);
        }
        this.car.nudge(d.nx * d.push * sign, d.nz * d.push * sign);
        this.pendingCollision = null;
        const mag = Math.hypot(dv[0], dv[1]);
        if (mag > 0.5) {
          this.audio.playImpact(Math.min(1, mag / 11), "car");
          this.shake = Math.max(this.shake, Math.min(0.5, mag / 16));
        }
      } else if (e.type === "found") {
        const d = e.data as { hiderId: string; seekerId: string; name: string };
        const myId = this.net?.playerId;
        if (d.hiderId === myId) this.opts.onToast("foundYou");
        else if (d.seekerId === myId) this.opts.onToast("youFound");
        else this.opts.onToast("found");
        this.audio.playChime(true);
      } else if (e.type === "round") {
        const d = e.data as { result: "hiders" | "seekers" };
        this.opts.onToast(d.result === "hiders" ? "hidersWin" : "seekersWin");
        this.audio.playChime(d.result === "seekers");
      } else if (e.type === "phase") {
        const d = e.data as { phase: string };
        if (d.phase === "hiding") this.opts.onToast("hidingPhase");
        if (d.phase === "seeking") this.opts.onToast("seekingPhase");
      } else if (e.type === "notice") {
        const d = e.data as { kind: string };
        this.opts.onToast(d.kind === "joined" ? "playerJoined" : "playerLeft");
      }
    }
  }

  /* ---------------------------------------------------------- minimap */

  private drawMinimap() {
    if (!this.minimap || this.mode !== "drive") return;
    const players: MinimapPlayer[] = [];
    const hideOthers = this.room?.mode === "hns";
    if (!hideOthers) {
      for (const r of this.remotes.values()) {
        players.push({
          x: r.car.x,
          z: r.car.z,
          yaw: r.car.yaw,
          color: r.player.color,
          isSelf: false,
        });
      }
    }
    this.minimap.draw(
      { x: this.car.x, z: this.car.z, yaw: this.car.yaw },
      {
        rotate: this.settings.minimapRotate,
        zoom: this.settings.minimapZoom,
        hideOthers,
        players,
      },
    );
  }

  private pushHud(dt: number) {
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 0.12;
    const car = this.car;
    this.opts.onHud({
      speed: car.speed * 3.6,
      gear: car.gear,
      rpm: car.rpm,
      surface: car.airborne ? "air" : car.surface,
      damage: car.damage,
      fps: this.fps,
      x: car.x,
      z: car.z,
      altitude: car.y,
      role: this.selfRole,
      found: this.selfFound,
      room: this.room,
      connected: this.net ? this.net.connected : true,
      latency: this.net ? this.net.latency : 0,
      proximity: this.proximity,
      frozen: this.frozen,
      secretsFound: this.discovered.size,
      cameraMode: this.settings.camera,
    });
  }

  private adaptResolution(dt: number) {
    if (!this.settings.dynamicResolution) return;
    this.adaptTimer += dt;
    if (this.adaptTimer < 1.2) return;
    this.adaptTimer = 0;
    const preset = QUALITY_PRESETS[this.settings.graphics];
    const max = Math.min(window.devicePixelRatio || 1, preset.pixelRatio);
    if (this.fps < 42 && this.currentPixelRatio > 0.62) {
      this.currentPixelRatio = Math.max(0.62, this.currentPixelRatio - 0.12);
      this.renderer.setPixelRatio(this.currentPixelRatio);
    } else if (this.fps > 57 && this.currentPixelRatio < max) {
      this.currentPixelRatio = Math.min(max, this.currentPixelRatio + 0.06);
      this.renderer.setPixelRatio(this.currentPixelRatio);
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("blur", this.onBlur);
    this.stopDrive();
    this.world?.dispose();
    this.envRT?.dispose();
    for (const d of this.disposeList) d.dispose();
    disposeObject(this.car.visual.group);
    this.renderer.dispose();
  }
}
