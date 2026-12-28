/**
 * In-process realtime room store.
 *
 * Architecture: hybrid client-authoritative movement + server-authoritative
 * collision resolution. Each client simulates its own car and reports state at
 * ~10 Hz. The server validates collisions (mass based impulse + positional
 * separation) and broadcasts the shared collision id to both participants so
 * both observe the same event exactly once. Remote cars are rendered with
 * interpolation buffers on the client.
 */

import { VEHICLE_MAP } from "@/lib/vehicles";

export type RoomMode = "follow" | "hns";
export type Phase = "lobby" | "hiding" | "seeking" | "ended";
export type Role = "seeker" | "hider";

export interface Player {
  id: string;
  /** Per-client token; prevents delayed packets from a previous connection taking over. */
  sessionId: string;
  name: string;
  vehicleId: string;
  color: string;
  role: Role;
  found: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  vx: number;
  vz: number;
  damage: number;
  seq: number;
  joinedAt: number;
  lastSeen: number;
}

export interface NetEvent {
  id: number;
  type: "collision" | "found" | "round" | "phase" | "notice";
  to?: string;
  data: Record<string, unknown>;
  time: number;
}

export interface Room {
  code: string;
  mode: RoomMode;
  name: string;
  hostId: string;
  hostName: string;
  phase: Phase;
  round: number;
  result: "hiders" | "seekers" | null;
  phaseEndsAt: number;
  createdAt: number;
  lastActivity: number;
  players: Map<string, Player>;
  events: NetEvent[];
  eventSeq: number;
  delivered: Map<string, number>;
  /** Explicitly departed players cannot be resurrected by a late sync request. */
  departed: Set<string>;
  pairCooldown: Map<string, number>;
  seekerOrder: string[];
  dbSyncedAt: number;
}

const HIDE_MS = 25_000;
const SEEK_MS = 240_000;
const MAX_PLAYERS = 8;
const PLAYER_TIMEOUT = 15_000;
const ROOM_TIMEOUT = 60_000;
const COLLISION_RADIUS = 2.35; // half-width of a car (average)
const COLLISION_COOLDOWN = 1_000;
const FIND_RADIUS = 9.5;

interface Store {
  rooms: Map<string, Room>;
}
const globalForRooms = globalThis as typeof globalThis & { __iranDriveRooms?: Store };
const store: Store = (globalForRooms.__iranDriveRooms ??= { rooms: new Map() });

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!store.rooms.has(code)) return code;
  }
  // Keep trying rather than returning a potentially duplicated fallback code.
  let code = "";
  do {
    code = Array.from({ length: 4 }, () =>
      CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)],
    ).join("");
  } while (store.rooms.has(code));
  return code;
}

const num = (v: unknown, fallback = 0) =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;
const str = (v: unknown, fallback: string, max = 24) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : fallback;

function pushEvent(room: Room, type: NetEvent["type"], data: Record<string, unknown>, to?: string) {
  const evt: NetEvent = { id: ++room.eventSeq, type, data, to, time: Date.now() };
  room.events.push(evt);
  if (room.events.length > 240) room.events.splice(0, room.events.length - 240);
  return evt;
}

export function prune() {
  const now = Date.now();
  for (const [code, room] of store.rooms) {
    for (const [id, p] of room.players) {
      if (now - p.lastSeen > PLAYER_TIMEOUT) {
        // Preserve host handover and the hide-and-seek seeker invariant on timeout.
        removePlayer(room, id);
      }
    }
    if (room.players.size === 0 && now - room.lastActivity > ROOM_TIMEOUT) {
      store.rooms.delete(code);
    }
  }
}

export function listRooms() {
  prune();
  return [...store.rooms.values()]
    .filter((r) => r.players.size > 0)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((r) => ({
      code: r.code,
      name: r.name,
      mode: r.mode,
      phase: r.phase,
      hostName: r.hostName,
      playerCount: r.players.size,
      maxPlayers: MAX_PLAYERS,
      createdAt: r.createdAt,
    }));
}

export function getRoom(code: string): Room | undefined {
  return store.rooms.get(code.toUpperCase());
}

export function createRoom(input: {
  playerId: string;
  sessionId?: string;
  name: string;
  roomName: string;
  mode: RoomMode;
  vehicleId: string;
  color: string;
}) {
  prune();
  const code = newCode();
  const now = Date.now();
  const room: Room = {
    code,
    mode: input.mode,
    name: str(input.roomName, "Iran Drive Room", 28),
    hostId: input.playerId,
    hostName: str(input.name, "Driver", 16),
    phase: "lobby",
    round: 0,
    result: null,
    phaseEndsAt: 0,
    createdAt: now,
    lastActivity: now,
    players: new Map(),
    events: [],
    eventSeq: 0,
    delivered: new Map(),
    departed: new Set(),
    pairCooldown: new Map(),
    seekerOrder: [],
    dbSyncedAt: 0,
  };
  store.rooms.set(code, room);
  addPlayer(room, {
    id: input.playerId,
    sessionId: input.sessionId,
    name: input.name,
    vehicleId: input.vehicleId,
    color: input.color,
  });
  return room;
}

export function addPlayer(
  room: Room,
  input: { id: string; sessionId?: string; name: string; vehicleId: string; color: string },
): { ok: boolean; error?: string } {
  const existing = room.players.get(input.id);
  if (existing) {
    // Do not let a second device silently take over an already-live player ID.
    // A genuine reconnect is allowed after the previous player has been removed.
    if (input.sessionId && existing.sessionId && existing.sessionId !== input.sessionId) {
      return { ok: false, error: "Player ID is already connected" };
    }
    if (input.sessionId && !existing.sessionId) existing.sessionId = str(input.sessionId, "legacy", 64);
    existing.lastSeen = Date.now();
    existing.name = str(input.name, existing.name, 16);
    existing.vehicleId = VEHICLE_MAP[input.vehicleId] ? input.vehicleId : existing.vehicleId;
    existing.color = str(input.color, existing.color, 9);
    room.departed.delete(input.id);
    room.delivered.set(input.id, room.eventSeq);
    return { ok: true };
  }
  if (room.players.size >= MAX_PLAYERS) return { ok: false, error: "Room is full" };
  const now = Date.now();
  room.players.set(input.id, {
    id: input.id,
    sessionId: str(input.sessionId, "legacy", 64),
    name: str(input.name, "Driver", 16),
    vehicleId: VEHICLE_MAP[input.vehicleId] ? input.vehicleId : "peugeot_206",
    color: str(input.color, "#e2e8f0", 9),
    role: "hider",
    found: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    vx: 0,
    vz: 0,
    damage: 0,
    seq: 0,
    joinedAt: now,
    lastSeen: now,
  });
  room.departed.delete(input.id);
  if (!room.hostId) {
    room.hostId = input.id;
    room.hostName = str(input.name, "Driver", 16);
  }
  room.lastActivity = now;
  pushEvent(room, "notice", { kind: "joined", playerId: input.id, name: input.name });
  // New/rejoining clients must not receive events from an earlier session.
  room.delivered.set(input.id, room.eventSeq);
  if (room.mode === "hns" && (room.phase === "hiding" || room.phase === "seeking")) {
    // keep a seeker alive (reconnects / late joiners) and hide everyone else
    const hasSeeker = [...room.players.values()].some((p) => p.role === "seeker");
    const p = room.players.get(input.id);
    if (p) p.role = hasSeeker ? "hider" : "seeker";
  }
  return { ok: true };
}

export function removePlayer(
  room: Room,
  playerId: string,
  explicitLeave = false,
  sessionId?: string,
) {
  const p = room.players.get(playerId);
  if (!p || (sessionId && p.sessionId && p.sessionId !== sessionId)) return;
  room.players.delete(playerId);
  if (explicitLeave) {
    room.departed.add(playerId);
    // Bound tombstones for long-lived public rooms.
    while (room.departed.size > 64) {
      const oldest = room.departed.values().next().value as string | undefined;
      if (!oldest) break;
      room.departed.delete(oldest);
    }
  }
  room.delivered.delete(playerId);
  pushEvent(room, "notice", { kind: "left", playerId, name: p.name });
  if (room.hostId === playerId) {
    const next = [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
    if (next) {
      room.hostId = next.id;
      room.hostName = next.name;
    } else {
      room.hostId = "";
      room.hostName = "";
    }
  }
  // keep a seeker alive in hide & seek
  if (room.mode === "hns" && room.phase !== "lobby" && room.phase !== "ended") {
    const hasSeeker = [...room.players.values()].some((x) => x.role === "seeker");
    if (!hasSeeker) {
      const next = [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) next.role = "seeker";
    }
  }
  room.lastActivity = Date.now();
}

/* ----------------------------------------------------------- hide & seek */

export function startRound(room: Room): { ok: boolean; error?: string } {
  if (room.phase !== "lobby" && room.phase !== "ended") {
    return { ok: false, error: "Round already in progress" };
  }
  const players = [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
  if (players.length < 2) {
    return { ok: false, error: "Need at least 2 players" };
  }
  room.round += 1;
  room.result = null;
  room.seekerOrder = players.map((p) => p.id);
  if (room.mode === "hns") {
    // rotate the seeker: host first, then next player in join order each round
    const seekerId = players[(room.round - 1) % players.length].id;
    for (const p of players) {
      p.role = p.id === seekerId ? "seeker" : "hider";
      p.found = false;
      p.damage = 0;
    }
    room.phase = "hiding";
    room.phaseEndsAt = Date.now() + HIDE_MS;
  } else {
    for (const p of players) {
      p.role = "hider";
      p.found = false;
      p.damage = 0;
    }
    room.phase = "seeking";
    room.phaseEndsAt = 0;
  }
  pushEvent(room, "phase", {
    phase: room.phase,
    round: room.round,
    phaseEndsAt: room.phaseEndsAt,
    seekerId: players.find((p) => p.role === "seeker")?.id ?? null,
  });
  room.lastActivity = Date.now();
  return { ok: true };
}

/* --------------------------------------------------------------- sync */

export interface SyncBody {
  playerId: string;
  sessionId?: string;
  name?: string;
  vehicleId?: string;
  color?: string;
  state?: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    speed: number;
    vx: number;
    vz: number;
    damage: number;
    seq: number;
  };
  collision?: { cid: string; otherId: string; nx: number; nz: number };
  ackEvent?: number;
}

export interface SyncResult {
  ok: boolean;
  error?: string;
  serverTime: number;
  room: {
    code: string;
    mode: RoomMode;
    name: string;
    phase: Phase;
    round: number;
    result: "hiders" | "seekers" | null;
    phaseEndsAt: number;
    hostId: string;
    playerCount: number;
  };
  self: { id: string; role: Role; found: boolean; x: number; z: number };
  players: {
    id: string;
    name: string;
    vehicleId: string;
    color: string;
    role: Role;
    found: boolean;
    x: number;
    y: number;
    z: number;
    yaw: number;
    speed: number;
    damage: number;
    seq: number;
    ts: number;
  }[];
  events: NetEvent[];
}

const finite = (v: unknown, f = 0) => (typeof v === "number" && Number.isFinite(v) ? v : f);

export function syncRoom(code: string, body: SyncBody): SyncResult | null {
  prune();
  const room = getRoom(code);
  if (!room) return null;
  const now = Date.now();

  const playerId = str(body.playerId, "", 48);
  const sessionId = str(body.sessionId, "", 64);
  if (!playerId || !sessionId) return null;
  let me = room.players.get(playerId);
  // Migrate an in-memory room created before session tokens were introduced.
  if (me && !me.sessionId) me.sessionId = sessionId;
  if (me && me.sessionId !== sessionId) return null;
  if (!me) {
    // Permit recovery after an ordinary timeout, but never resurrect a player
    // who explicitly left while an older sync request was still in flight.
    if (room.departed.has(playerId)) return null;
    const res = addPlayer(room, {
      id: playerId,
      sessionId,
      name: str(body.name, "Driver", 16),
      vehicleId: str(body.vehicleId, "peugeot_206", 40),
      color: str(body.color, "#e2e8f0", 9),
    });
    if (!res.ok) return null;
    me = room.players.get(playerId);
    if (!me) return null;
  }
  me.lastSeen = now;
  if (body.name) me.name = str(body.name, me.name, 16);
  if (body.vehicleId && VEHICLE_MAP[body.vehicleId]) me.vehicleId = body.vehicleId;
  if (body.color) me.color = str(body.color, me.color, 9);

  const s = body.state;
  const frozen = room.mode === "hns" && (
    (me.role === "seeker" && room.phase === "hiding") ||
    (me.role === "hider" && me.found)
  );
  // Ignore out-of-order movement packets. They can arrive after a slow mobile
  // connection recovers and must never rewind a car to an older position.
  const incomingSeq = s ? finite(s.seq, -1) : -1;
  const isFreshState = !!s && incomingSeq > me.seq;
  if (s && isFreshState && !frozen) {
    me.x = Math.max(-3100, Math.min(3100, finite(s.x)));
    me.y = Math.max(-20, Math.min(400, finite(s.y)));
    me.z = Math.max(-3100, Math.min(3100, finite(s.z)));
    me.yaw = finite(s.yaw);
    me.speed = Math.max(0, Math.min(120, finite(s.speed)));
    me.vx = Math.max(-120, Math.min(120, finite(s.vx)));
    me.vz = Math.max(-120, Math.min(120, finite(s.vz)));
    me.damage = Math.max(0, Math.min(1, finite(s.damage)));
    me.seq = incomingSeq;
  }
  room.lastActivity = now;

  /* ----------------------------------------------- reported collisions */
  if (body.collision && body.collision.otherId) {
    resolveCollision(room, me.id, str(body.collision.otherId, "", 48), finite(body.collision.nx), finite(body.collision.nz), str(body.collision.cid, "", 64), now);
  }

  /* ------------------------------------------- automatic proximity pass */
  const list = [...room.players.values()];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (a.seq === 0 || b.seq === 0) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist > COLLISION_RADIUS * 2 || dist < 0.05) continue;
      if (Math.abs(a.y - b.y) > 2.2) continue;
      const inv = 1 / dist;
      resolveCollision(room, a.id, b.id, dx * inv, dz * inv, `s${now}${i}${j}`, now);
    }
  }

  /* ------------------------------------------------------ hide & seek */
  if (room.mode === "hns") {
    if (room.phase === "hiding" && now >= room.phaseEndsAt) {
      room.phase = "seeking";
      room.phaseEndsAt = now + SEEK_MS;
      pushEvent(room, "phase", { phase: room.phase, round: room.round, phaseEndsAt: room.phaseEndsAt });
    } else if (room.phase === "seeking") {
      const seekers = list.filter((p) => p.role === "seeker");
      const hiders = list.filter((p) => p.role === "hider" && !p.found);
      for (const seeker of seekers) {
        for (const hider of hiders) {
          const d = Math.hypot(seeker.x - hider.x, seeker.z - hider.z);
          if (d < FIND_RADIUS) {
            hider.found = true;
            pushEvent(room, "found", { hiderId: hider.id, seekerId: seeker.id, name: hider.name, distance: d });
          }
        }
      }
      const remaining = [...room.players.values()].filter((p) => p.role === "hider" && !p.found);
      if (remaining.length === 0 && room.players.size > 1) {
        room.phase = "ended";
        room.result = "seekers";
        room.phaseEndsAt = now;
        pushEvent(room, "round", { result: "seekers", round: room.round });
      } else if (now >= room.phaseEndsAt) {
        room.phase = "ended";
        room.result = "hiders";
        pushEvent(room, "round", { result: "hiders", round: room.round });
      }
    }
  }

  /* ------------------------------------------------------- deliver events */
  const lastDelivered = room.delivered.get(me.id) ?? 0;
  const events = room.events.filter(
    (e) => e.id > lastDelivered && (!e.to || e.to === me.id),
  );
  room.delivered.set(me.id, room.eventSeq);

  const players = [...room.players.values()]
    .filter((p) => p.id !== me.id)
    .map((p) => ({
      id: p.id,
      name: p.name,
      vehicleId: p.vehicleId,
      color: p.color,
      role: p.role,
      found: p.found,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      speed: p.speed,
      damage: p.damage,
      seq: p.seq,
      ts: now,
    }));

  return {
    ok: true,
    serverTime: now,
    room: {
      code: room.code,
      mode: room.mode,
      name: room.name,
      phase: room.phase,
      round: room.round,
      result: room.result,
      phaseEndsAt: room.phaseEndsAt,
      hostId: room.hostId,
      playerCount: room.players.size,
    },
    self: { id: me.id, role: me.role, found: me.found, x: me.x, z: me.z },
    players,
    events,
  };
}

function massOf(vehicleId: string): number {
  return VEHICLE_MAP[vehicleId]?.mass ?? 1200;
}

function resolveCollision(
  room: Room,
  aId: string,
  bId: string,
  nxIn: number,
  nzIn: number,
  cid: string,
  now: number,
) {
  const a = room.players.get(aId);
  const b = room.players.get(bId);
  if (!a || !b || a.id === b.id) return;
  if (Math.hypot(nxIn, nzIn) < 1e-3) return;
  const nLen = Math.hypot(nxIn, nzIn) || 1;
  const nx = nxIn / nLen;
  const nz = nzIn / nLen;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  // validation: they really have to be close to each other
  if (dist > 8.5) return;
  if (Math.abs(a.y - b.y) > 3.5) return;
  const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
  const last = room.pairCooldown.get(pairKey) ?? 0;
  if (now - last < COLLISION_COOLDOWN) return;

  const mA = massOf(a.vehicleId);
  const mB = massOf(b.vehicleId);
  // relative velocity along the contact normal
  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const vRel = rvx * nx + rvz * nz;
  const restitution = 0.28;
  let j = 0;
  if (vRel < -0.35) {
    j = (-(1 + restitution) * vRel) / (1 / mA + 1 / mB);
  }
  let dvxA = (-j / mA) * nx;
  let dvzA = (-j / mA) * nz;
  let dvxB = (j / mB) * nx;
  let dvzB = (j / mB) * nz;
  // never teleport: clamp the impulse to 11 m/s of velocity change
  const clampV = (x: number, z: number) => {
    const m = Math.hypot(x, z);
    if (m > 11) {
      const k = 11 / m;
      return [x * k, z * k] as const;
    }
    return [x, z] as const;
  };
  [dvxA, dvzA] = clampV(dvxA, dvzA);
  [dvxB, dvzB] = clampV(dvxB, dvzB);
  // positional separation so cars never pass through each other
  const overlap = Math.max(0, COLLISION_RADIUS * 2 - dist);
  const push = Math.min(overlap * 0.5, 1.2);

  room.pairCooldown.set(pairKey, now);
  pushEvent(room, "collision", {
    cid,
    a: a.id,
    b: b.id,
    nx,
    nz,
    dvA: [dvxA, dvzA],
    dvB: [dvxB, dvzB],
    push,
    vRel,
    x: (a.x + b.x) / 2,
    z: (a.z + b.z) / 2,
  });
}
