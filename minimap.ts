import { LAKES, RIVER, getWorld } from "@/lib/world";

export interface MinimapPlayer {
  x: number;
  z: number;
  yaw: number;
  color: string;
  isSelf: boolean;
}

export interface MinimapOptions {
  rotate: boolean;
  zoom: number;
  /** in Hide & Seek nothing reveals other players */
  hideOthers: boolean;
  players: MinimapPlayer[];
}

/**
 * Local-only minimap. The world is never shown from above: only a ~200 m
 * radius around the player's own vehicle is rendered, drawn from the road
 * graph and block data (no full-map texture exists anywhere).
 */
export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private size = 0;
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d context unavailable");
    this.ctx = ctx;
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssSize = Math.max(120, Math.round(rect.width || 200));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.size = cssSize;
    this.canvas.width = Math.round(cssSize * this.dpr);
    this.canvas.height = Math.round(cssSize * this.dpr);
  }

  draw(self: { x: number; z: number; yaw: number }, opts: MinimapOptions) {
    const ctx = this.ctx;
    const size = this.size;
    const dpr = this.dpr;
    const world = getWorld();
    const rangeM = 230 / Math.max(0.5, opts.zoom);
    const scale = size / 2 / rangeM; // px per metre

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#0a1219";
    ctx.fillRect(0, 0, size, size);

    const cosY = Math.cos(self.yaw);
    const sinY = Math.sin(self.yaw);
    const rotate = opts.rotate;
    const project = (x: number, z: number): [number, number] => {
      const dx = x - self.x;
      const dz = z - self.z;
      if (rotate) {
        // right vector (cos, -sin), forward (sin, cos); up = forward
        const sx = dx * cosY - dz * sinY;
        const sy = -(dx * sinY + dz * cosY);
        return [size / 2 + sx * scale, size / 2 + sy * scale];
      }
      return [size / 2 + dx * scale, size / 2 - dz * scale];
    };

    const cull = rangeM + 60;

    // ---- water
    ctx.strokeStyle = "rgba(58,132,178,0.85)";
    ctx.lineWidth = 26 * scale;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    let pen = false;
    for (const [rx, rz] of RIVER) {
      if (Math.abs(rx - self.x) > cull && Math.abs(rz - self.z) > cull) {
        pen = false;
        continue;
      }
      const [px, py] = project(rx, rz);
      if (!pen) {
        ctx.moveTo(px, py);
        pen = true;
      } else ctx.lineTo(px, py);
    }
    ctx.stroke();
    for (const lake of LAKES) {
      if (Math.abs(lake.x - self.x) > cull || Math.abs(lake.z - self.z) > cull) continue;
      const [px, py] = project(lake.x, lake.z);
      ctx.beginPath();
      ctx.arc(px, py, lake.r * scale, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(58,132,178,0.85)";
      ctx.fill();
    }

    // ---- city blocks
    ctx.fillStyle = "rgba(52,66,80,0.85)";
    for (const b of world.blocks) {
      const cx = (b.x0 + b.x1) / 2;
      const cz = (b.z0 + b.z1) / 2;
      if (Math.abs(cx - self.x) > cull || Math.abs(cz - self.z) > cull) continue;
      const [px, py] = project(b.x0, b.z0);
      const [qx, qy] = project(b.x1, b.z1);
      ctx.fillRect(px, py, qx - px, qy - py);
    }

    // ---- roads
    ctx.lineCap = "round";
    for (const road of world.roads) {
      const pts = road.pts;
      const color =
        road.kind === "dirt"
          ? "rgba(150,124,86,0.9)"
          : road.kind === "avenue"
            ? "rgba(120,133,148,0.95)"
            : road.kind === "country"
              ? "rgba(96,110,126,0.9)"
              : "rgba(84,96,110,0.9)";
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.5, road.width * scale);
      ctx.beginPath();
      let drawing = false;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (Math.abs(p.x - self.x) > cull || Math.abs(p.z - self.z) > cull) {
          drawing = false;
          continue;
        }
        const [px, py] = project(p.x, p.z);
        if (!drawing) {
          ctx.moveTo(px, py);
          drawing = true;
        } else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // ---- known landmarks (public POIs only; secrets are never marked)
    for (const poi of world.pois) {
      if (Math.abs(poi.x - self.x) > cull || Math.abs(poi.z - self.z) > cull) continue;
      const [px, py] = project(poi.x, poi.z);
      ctx.fillStyle = poi.kind === "tower" ? "rgba(255,196,80,0.95)" : "rgba(190,205,220,0.7)";
      ctx.beginPath();
      ctx.arc(px, py, poi.kind === "tower" ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (poi.kind === "tower") {
        ctx.strokeStyle = "rgba(255,196,80,0.5)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // ---- other vehicles (never in Hide & Seek)
    if (!opts.hideOthers) {
      for (const p of opts.players) {
        if (p.isSelf) continue;
        if (Math.abs(p.x - self.x) > cull || Math.abs(p.z - self.z) > cull) continue;
        const [px, py] = project(p.x, p.z);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rotate ? -(p.yaw - self.yaw) : -p.yaw);
        ctx.fillStyle = p.color || "#f87171";
        ctx.beginPath();
        ctx.moveTo(0, -4.5);
        ctx.lineTo(3.2, 3.6);
        ctx.lineTo(-3.2, 3.6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // ---- player arrow
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(5.5, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-5.5, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // ---- chrome
    ctx.strokeStyle = "rgba(148,180,210,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
    ctx.stroke();

    // north marker
    const northAngle = rotate ? -self.yaw : 0;
    const nx = size / 2 + Math.sin(northAngle) * (size / 2 - 12);
    const ny = size / 2 - Math.cos(northAngle) * (size / 2 - 12);
    ctx.fillStyle = "rgba(240,220,140,0.95)";
    ctx.font = "bold 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", nx, ny);
  }
}
