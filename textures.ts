import * as THREE from "three";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function tex(c: HTMLCanvasElement, opts: { repeat?: [number, number]; srgb?: boolean } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function roadTexture(): THREE.CanvasTexture {
  const c = canvas(256, 1024);
  const g = c.getContext("2d")!;
  g.scale(2, 2);
  g.fillStyle = "#2a2c30";
  g.fillRect(0, 0, 128, 512);
  const r = rng(7);
  for (let i = 0; i < 36000; i++) {
    const v = 34 + r() * 26;
    g.fillStyle = `rgba(${v},${v},${v + 4},${0.35 + r() * 0.4})`;
    g.fillRect(r() * 128, r() * 512, 1.5, 1.5);
  }
  // edge lines
  g.fillStyle = "rgba(226,224,208,0.55)";
  g.fillRect(4, 0, 3, 512);
  g.fillRect(121, 0, 3, 512);
  // dashed centre line
  g.fillStyle = "rgba(236,228,186,0.9)";
  for (let y = 0; y < 512; y += 128) g.fillRect(62, y, 4, 70);
  return tex(c);
}

export function dirtRoadTexture(): THREE.CanvasTexture {
  const c = canvas(256, 1024);
  const g = c.getContext("2d")!;
  g.scale(2, 2);
  g.fillStyle = "#6a5844";
  g.fillRect(0, 0, 128, 512);
  const r = rng(21);
  for (let i = 0; i < 48000; i++) {
    const t = 70 + r() * 70;
    g.fillStyle = `rgba(${t},${t * 0.86},${t * 0.66},${0.3 + r() * 0.5})`;
    g.fillRect(r() * 128, r() * 512, 2, 2);
  }
  g.fillStyle = "rgba(48,38,28,0.35)";
  g.fillRect(26, 0, 20, 512);
  g.fillRect(82, 0, 20, 512);
  return tex(c);
}

export function groundTexture(): THREE.CanvasTexture {
  const c = canvas(512, 512);
  const g = c.getContext("2d")!;
  g.scale(2, 2);
  g.fillStyle = "#8f9a86";
  g.fillRect(0, 0, 256, 256);
  const r = rng(3);
  for (let i = 0; i < 80000; i++) {
    const t = r();
    g.fillStyle =
      t > 0.5
        ? `rgba(255,255,255,${0.03 + r() * 0.08})`
        : `rgba(40,50,30,${0.04 + r() * 0.1})`;
    g.fillRect(r() * 256, r() * 256, 2 + r() * 3, 2 + r() * 3);
  }
  for (let i = 0; i < 60; i++) {
    g.strokeStyle = `rgba(70,90,50,${0.05 + r() * 0.12})`;
    g.lineWidth = 1 + r() * 2;
    g.beginPath();
    const x = r() * 256;
    const y = r() * 256;
    g.moveTo(x, y);
    g.lineTo(x + (r() - 0.5) * 40, y + (r() - 0.5) * 40);
    g.stroke();
  }
  return tex(c, { repeat: [1, 1] });
}

export function concreteTexture(): THREE.CanvasTexture {
  const c = canvas(512, 512);
  const g = c.getContext("2d")!;
  g.scale(2, 2);
  g.fillStyle = "#9a9a98";
  g.fillRect(0, 0, 256, 256);
  const r = rng(11);
  for (let i = 0; i < 64000; i++) {
    const v = 130 + r() * 60;
    g.fillStyle = `rgba(${v},${v},${v - 4},${0.15 + r() * 0.3})`;
    g.fillRect(r() * 256, r() * 256, 2, 2);
  }
  g.strokeStyle = "rgba(90,90,90,0.35)";
  g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    g.beginPath();
    g.moveTo(0, i);
    g.lineTo(256, i);
    g.stroke();
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 256);
    g.stroke();
  }
  return tex(c);
}

export interface FacadeSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/** One tileable cell containing a 2x2 window grid; UV scale decides the real size. */
export function facadeTextures(kind: 0 | 1 | 2): FacadeSet {
  const size = 128;
  const c = canvas(size * 2, size * 2);
  const g = c.getContext("2d")!;
  g.scale(2, 2);
  const ec = canvas(size * 2, size * 2);
  const eg = ec.getContext("2d")!;
  eg.scale(2, 2);
  eg.fillStyle = "#000";
  eg.fillRect(0, 0, size, size);
  const r = rng(kind * 97 + 5);

  if (kind === 0) {
    g.fillStyle = "#39465a";
    g.fillRect(0, 0, size, size);
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const x = col * 64;
        const y = row * 64;
        const grad = g.createLinearGradient(x, y, x + 64, y + 56);
        grad.addColorStop(0, "#7ea3d0");
        grad.addColorStop(1, "#3f5878");
        g.fillStyle = grad;
        g.fillRect(x + 5, y + 4, 54, 54);
        g.fillStyle = "rgba(20,28,40,0.85)";
        g.fillRect(x + 30, y + 4, 4, 54);
        g.fillRect(x + 5, y + 30, 54, 3);
        if (r() > 0.45) {
          eg.fillStyle = r() > 0.5 ? "#ffd9a0" : "#bfe0ff";
          eg.globalAlpha = 0.55 + r() * 0.45;
          eg.fillRect(x + 7, y + 6, 50, 50);
          eg.globalAlpha = 1;
        }
      }
    }
  } else if (kind === 1) {
    g.fillStyle = "#c3b49c";
    g.fillRect(0, 0, size, size);
    g.fillStyle = "rgba(150,130,105,0.5)";
    for (let i = 0; i < size; i += 8) g.fillRect(0, i, size, 2);
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const x = col * 64;
        const y = row * 64;
        g.fillStyle = "#2b3644";
        g.fillRect(x + 12, y + 8, 40, 46);
        g.strokeStyle = "#e8e2d4";
        g.lineWidth = 3;
        g.strokeRect(x + 12, y + 8, 40, 46);
        g.fillStyle = "rgba(200,220,240,0.18)";
        g.fillRect(x + 14, y + 10, 16, 42);
        if (r() > 0.55) {
          eg.fillStyle = r() > 0.5 ? "#ffcf87" : "#e8f4ff";
          eg.globalAlpha = 0.6 + r() * 0.4;
          eg.fillRect(x + 13, y + 9, 38, 44);
          eg.globalAlpha = 1;
        }
      }
    }
  } else {
    g.fillStyle = "#9fa5aa";
    g.fillRect(0, 0, size, size);
    g.fillStyle = "rgba(120,126,132,0.9)";
    for (let i = 0; i < size; i += 16) g.fillRect(0, i, size, 5);
    g.fillStyle = "rgba(70,76,82,0.65)";
    g.fillRect(44, 0, 6, size);
    g.fillRect(12, 20, 34, 34);
  }
  return { map: tex(c), emissiveMap: tex(ec) };
}

export function plateTexture(text: string): THREE.CanvasTexture {
  const c = canvas(512, 128);
  const g = c.getContext("2d")!;
  g.scale(2, 2);
  g.fillStyle = "#f2f2ec";
  g.fillRect(0, 0, 256, 64);
  g.strokeStyle = "#16181c";
  g.lineWidth = 5;
  g.strokeRect(3, 3, 250, 58);
  g.fillStyle = "#1c3f94";
  g.fillRect(6, 6, 34, 52);
  g.fillStyle = "#ffffff";
  g.font = "bold 20px system-ui, sans-serif";
  g.fillText("IR", 12, 30);
  g.fillStyle = "#16181c";
  g.font = "bold 34px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text.slice(0, 10), 148, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export function smokeTexture(): THREE.CanvasTexture {
  const c = canvas(64, 64);
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, "rgba(255,255,255,0.85)");
  grad.addColorStop(0.4, "rgba(240,240,240,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function cloudTexture(): THREE.CanvasTexture {
  const c = canvas(512, 512);
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 512, 512);
  const r = rng(29);
  for (let i = 0; i < 260; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const rad = 18 + r() * 70;
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    const a = 0.05 + r() * 0.12;
    grad.addColorStop(0, `rgba(255,255,255,${a})`);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}
