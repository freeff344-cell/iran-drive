import {
  addPlayer as addLocalPlayer,
  createRoom as createLocalRoom,
  getRoom as getLocalRoom,
  removePlayer as removeLocalPlayer,
  startRound as startLocalRound,
  syncRoom as syncLocalRoom,
  type Room as LocalRoom,
  type SyncBody as LocalSyncBody,
} from "../lib/roomCore";

async function fetchJson<T>(url: string, init: RequestInit = {}, timeoutMs = 7000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const body = await response.json().catch(() => null) as { error?: unknown } | null;
    if (!response.ok) {
      const message = typeof body?.error === "string" ? body.error : `http_${response.status}`;
      throw new Error(message);
    }
    if (body === null) throw new Error("invalid_server_response");
    return body as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("request_timeout");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export interface NetPlayerState {
  id: string;
  name: string;
  vehicleId: string;
  color: string;
  role: "seeker" | "hider";
  found: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  damage: number;
  seq: number;
  ts: number;
}

export interface NetEvent {
  id: number;
  type: "collision" | "found" | "round" | "phase" | "notice";
  to?: string;
  data: Record<string, unknown>;
  time: number;
}

export interface NetSelfState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  vx: number;
  vz: number;
  damage: number;
  seq: number;
}

export interface SyncResponse {
  ok: boolean;
  serverTime: number;
  room: {
    code: string;
    mode: "follow" | "hns";
    name: string;
    phase: "lobby" | "hiding" | "seeking" | "ended";
    round: number;
    result: "hiders" | "seekers" | null;
    phaseEndsAt: number;
    hostId: string;
    playerCount: number;
  };
  self: { id: string; role: "seeker" | "hider"; found: boolean; x: number; z: number };
  players: NetPlayerState[];
  events: NetEvent[];
}

export interface CollisionReport {
  cid: string;
  otherId: string;
  nx: number;
  nz: number;
}

export interface RoomView {
  code: string;
  mode: "follow" | "hns";
  name: string;
  phase: "lobby" | "hiding" | "seeking" | "ended";
  hostId: string;
  round: number;
  result: "hiders" | "seekers" | null;
  phaseEndsAt: number;
  players: {
    id: string;
    name: string;
    vehicleId: string;
    color: string;
    role: "seeker" | "hider";
    found: boolean;
  }[];
}

/**
 * Multiplayer transport: HTTP long-poll style sync (~11 Hz) against the
 * authoritative room store. Handles reconnects, latency measurement and
 * request timeouts.
 */
export class NetClient {
  roomCode = "";
  playerId = "";
  name = "Driver";
  vehicleId = "peugeot_206";
  color = "#e2e8f0";
  connected = false;
  latency = 0;
  lastError: string | null = null;
  private failures = 0;
  private seq = 0;
  readonly sessionId = (() => {
    try {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    } catch { /* use the local fallback below */ }
    return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  })();

  constructor(private base = "") {}

  private url(path: string) {
    return `${this.base}/api/rooms/${encodeURIComponent(this.roomCode)}${path}`;
  }

  async createRoom(input: {
    roomName: string;
    mode: "follow" | "hns";
    playerId: string;
    name: string;
    vehicleId: string;
    color: string;
  }) {
    this.playerId = input.playerId;
    this.name = input.name;
    this.vehicleId = input.vehicleId;
    this.color = input.color;
    const json = await fetchJson<{ room: RoomView }>(`${this.base}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...input, sessionId: this.sessionId }),
    });
    if (!json.room?.code) throw new Error("invalid_server_response");
    this.roomCode = json.room.code;
    this.connected = true;
    return json.room;
  }

  async action(
    action: "join" | "start" | "leave" | "restart",
    payload: {
      playerId?: string;
      name?: string;
      vehicleId?: string;
      color?: string;
    },
  ): Promise<RoomView> {
    const json = await fetchJson<{ room: RoomView }>(this.url("/action"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, ...payload, sessionId: this.sessionId }),
    });
    if (!json.room?.code) throw new Error("invalid_server_response");
    return json.room;
  }

  async joinRoom(code: string, payload: { playerId: string; name: string; vehicleId: string; color: string }) {
    this.roomCode = code.toUpperCase().trim();
    this.playerId = payload.playerId;
    this.name = payload.name;
    this.vehicleId = payload.vehicleId;
    this.color = payload.color;
    const room = await this.action("join", payload);
    this.connected = true;
    return room;
  }

  async sync(state: NetSelfState, collision: CollisionReport | null): Promise<SyncResponse | null> {
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(this.url("/sync"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          playerId: this.playerId,
          sessionId: this.sessionId,
          name: this.name,
          vehicleId: this.vehicleId,
          color: this.color,
          state: { ...state, seq: ++this.seq },
          collision: collision ?? undefined,
        }),
      });
      if (!res.ok) {
        this.failures++;
        if (this.failures > 2) this.connected = false;
        const json = await res.json().catch(() => null);
        this.lastError = typeof json?.error === "string" ? json.error : `sync ${res.status}`;
        return null;
      }
      const json = (await res.json()) as SyncResponse;
      if (!json || !json.room || !json.self || !Array.isArray(json.players) || !Array.isArray(json.events)) {
        throw new Error("invalid_server_response");
      }
      this.latency = Math.round(performance.now() - started);
      this.failures = 0;
      this.connected = true;
      this.lastError = null;
      return json;
    } catch (error) {
      this.failures++;
      if (this.failures > 1) this.connected = false;
      this.lastError = error instanceof Error && error.name === "AbortError"
        ? "request_timeout"
        : error instanceof Error ? error.message : "network error";
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

export async function fetchRooms(): Promise<
  {
    code: string;
    name: string;
    mode: "follow" | "hns";
    phase: string;
    hostName: string;
    playerCount: number;
    maxPlayers: number;
    createdAt: number;
  }[]
> {
  try {
    const json = await fetchJson<{ rooms?: unknown }>("/api/rooms", { cache: "no-store" }, 5000);
    return Array.isArray(json.rooms) ? json.rooms as Awaited<ReturnType<typeof fetchRooms>> : [];
  } catch {
    // The local single-player game remains available without a network.
    return [];
  }
}

/* -------------------------------------------------------------------------
 * Direct hotspot multiplayer (WebRTC DataChannel, host-candidate only).
 * No internet signalling, STUN, TURN or hosted room API is used. Because a
 * browser cannot scan/listen for LAN peers, phones exchange a short-lived
 * offer/answer text once; all movement and game data then travels locally.
 * ---------------------------------------------------------------------- */

type HotspotOffer = {
  kind: "iran-drive-hotspot-offer";
  version: 1;
  token: string;
  room: { code: string; name: string; mode: "follow" | "hns"; hostId: string; hostName: string };
  host: { id: string; name: string; vehicleId: string; color: string };
  description: RTCSessionDescriptionInit;
};

type HotspotAnswer = {
  kind: "iran-drive-hotspot-answer";
  version: 1;
  token: string;
  code: string;
  guest: { id: string; name: string; vehicleId: string; color: string; sessionId: string };
  description: RTCSessionDescriptionInit;
};

type HotspotPeer = {
  token: string;
  pc: RTCPeerConnection;
  channel: RTCDataChannel;
  playerId?: string;
  sessionId?: string;
  expectedPlayerId?: string;
  expectedSessionId?: string;
  inviteTimer?: number;
  heartbeatTimer?: number;
  disconnectTimer?: number;
  lastMessageAt?: number;
  rttMs?: number;
  accepting?: boolean;
  joined?: boolean;
};

type HotspotMessage = {
  type: string;
  requestId?: string;
  playerId?: string;
  sessionId?: string;
  name?: string;
  vehicleId?: string;
  color?: string;
  body?: LocalSyncBody;
  action?: "start" | "restart" | "leave";
  result?: SyncResponse;
  room?: RoomView;
  error?: string;
  sentAt?: number;
};

const HOTSPOT_HEARTBEAT_MS = 4_000;
const HOTSPOT_STALE_MS = 32_000;
const HOTSPOT_DISCONNECT_GRACE_MS = 12_000;
const HOTSPOT_MAX_BUFFERED_BYTES = 128 * 1024;
const HOTSPOT_LOW_BUFFER_BYTES = 32 * 1024;

function createHotspotPeerConnection(): RTCPeerConnection {
  // Deliberately local-only: no STUN/TURN or internet dependency. The larger
  // candidate pool and bundled transport improve gathering on mobile hotspots.
  return new RTCPeerConnection({
    iceServers: [],
    iceCandidatePoolSize: 4,
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
  });
}

function hotspotId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch { /* use fallback */ }
  return `lan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function hotspotRoomView(room: LocalRoom): RoomView {
  return {
    code: room.code,
    mode: room.mode,
    name: room.name,
    phase: room.phase,
    hostId: room.hostId,
    round: room.round,
    result: room.result,
    phaseEndsAt: room.phaseEndsAt,
    players: [...room.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      vehicleId: p.vehicleId,
      color: p.color,
      role: p.role,
      found: p.found,
    })),
  };
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 14_000): Promise<boolean> {
  if (pc.iceGatheringState === "complete") return Promise.resolve(true);
  return new Promise((resolve) => {
    let finished = false;
    const finish = (complete: boolean) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve(complete);
    };
    const check = () => {
      if (pc.iceGatheringState === "complete") finish(true);
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    pc.addEventListener("icegatheringstatechange", check);
    check();
  });
}

function waitForOpen(channel: RTCDataChannel, timeoutMs = 12_000): Promise<void> {
  if (channel.readyState === "open") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      window.clearTimeout(timer);
      channel.removeEventListener("open", onOpen);
      channel.removeEventListener("close", onClose);
      error ? reject(error) : resolve();
    };
    const onOpen = () => finish();
    const onClose = () => finish(new Error("hotspot_connection_closed"));
    const timer = window.setTimeout(() => finish(new Error("hotspot_connection_timeout")), timeoutMs);
    channel.addEventListener("open", onOpen, { once: true });
    channel.addEventListener("close", onClose, { once: true });
  });
}

function parseSignal<T extends { kind: string; version: number }>(raw: string, kind: T["kind"]): T {
  if (typeof raw !== "string" || raw.length > 100_000) throw new Error("invalid_hotspot_code");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("invalid_hotspot_code"); }
  if (!value || typeof value !== "object") throw new Error("invalid_hotspot_code");
  const signal = value as T;
  if (signal.kind !== kind || signal.version !== 1) throw new Error("wrong_hotspot_code_type");
  return signal;
}

function sendHotspot(channel: RTCDataChannel, message: HotspotMessage) {
  if (channel.readyState !== "open") throw new Error("hotspot_not_connected");
  // Bound the browser's outgoing queue. A slow phone must not accumulate
  // seconds of stale driving positions behind reliable ordered packets.
  if (channel.bufferedAmount > HOTSPOT_MAX_BUFFERED_BYTES) {
    throw new Error("hotspot_link_congested");
  }
  const payload = JSON.stringify(message);
  if (payload.length > 256 * 1024) throw new Error("hotspot_message_too_large");
  channel.send(payload);
}

export class HotspotNetClient extends NetClient {
  shareOffer = "";
  shareAnswer = "";
  private role: "host" | "guest" | null = null;
  private roomMode: "follow" | "hns" = "follow";
  private peers = new Map<string, HotspotPeer>();
  private pendingPeers = new Map<string, HotspotPeer>();
  private guestPeer: HotspotPeer | null = null;
  private requestCounter = 0;
  private syncWaiters = new Map<string, (value: SyncResponse | null) => void>();
  private actionWaiters = new Map<string, { resolve: (value: RoomView) => void; reject: (reason: Error) => void }>();
  private lanSeq = 0;
  private syncInFlight = false;
  private syncMisses = 0;
  private guestApproved = false;

  constructor() {
    super("");
  }

  private requireRtc() {
    if (typeof RTCPeerConnection === "undefined") {
      throw new Error("hotspot_webrtc_not_supported");
    }
  }

  private currentRoom() {
    const room = getLocalRoom(this.roomCode);
    if (!room) throw new Error("hotspot_room_closed");
    return room;
  }

  private clearPeerTimers(peer: HotspotPeer) {
    if (peer.inviteTimer !== undefined) window.clearTimeout(peer.inviteTimer);
    if (peer.heartbeatTimer !== undefined) window.clearInterval(peer.heartbeatTimer);
    if (peer.disconnectTimer !== undefined) window.clearTimeout(peer.disconnectTimer);
    peer.inviteTimer = undefined;
    peer.heartbeatTimer = undefined;
    peer.disconnectTimer = undefined;
  }

  private startPeerHeartbeat(peer: HotspotPeer, onStale: () => void) {
    if (peer.heartbeatTimer !== undefined) window.clearInterval(peer.heartbeatTimer);
    peer.lastMessageAt = Date.now();
    peer.heartbeatTimer = window.setInterval(() => {
      if (peer.channel.readyState !== "open") {
        onStale();
        return;
      }
      if (Date.now() - (peer.lastMessageAt ?? 0) > HOTSPOT_STALE_MS) {
        this.lastError = "hotspot_link_lost";
        onStale();
        return;
      }
      try {
        sendHotspot(peer.channel, { type: "ping", sentAt: Date.now() });
      } catch {
        // Temporary congestion is not immediately treated as a disconnect;
        // the next heartbeat or gameplay sync gets another chance.
      }
    }, HOTSPOT_HEARTBEAT_MS);
  }

  private notePeerMessage(peer: HotspotPeer) {
    peer.lastMessageAt = Date.now();
  }

  private handlePeerPing(peer: HotspotPeer, message: HotspotMessage) {
    this.notePeerMessage(peer);
    if (message.type === "ping") {
      try { sendHotspot(peer.channel, { type: "pong", sentAt: message.sentAt }); } catch { /* retry on next heartbeat */ }
      return true;
    }
    if (message.type === "pong") {
      if (typeof message.sentAt === "number" && Number.isFinite(message.sentAt)) {
        peer.rttMs = Math.max(0, Math.min(60_000, Date.now() - message.sentAt));
        this.latency = peer.rttMs;
      }
      return true;
    }
    return false;
  }

  private watchHostPeerConnection(peer: HotspotPeer) {
    peer.pc.onconnectionstatechange = () => {
      const state = peer.pc.connectionState;
      if (state === "connected" || state === "connecting") {
        if (peer.disconnectTimer !== undefined) window.clearTimeout(peer.disconnectTimer);
        peer.disconnectTimer = undefined;
        return;
      }
      if (state === "disconnected") {
        if (peer.disconnectTimer === undefined) {
          peer.disconnectTimer = window.setTimeout(() => {
            peer.disconnectTimer = undefined;
            if (peer.pc.connectionState === "disconnected") {
              try { peer.channel.close(); } catch { /* already closed */ }
              try { peer.pc.close(); } catch { /* already closed */ }
              this.onHostPeerClosed(peer);
            }
          }, HOTSPOT_DISCONNECT_GRACE_MS);
        }
        return;
      }
      if (state === "failed" || state === "closed") this.onHostPeerClosed(peer);
    };
  }

  async createRoom(input: {
    roomName: string;
    mode: "follow" | "hns";
    playerId: string;
    name: string;
    vehicleId: string;
    color: string;
  }): Promise<RoomView> {
    this.requireRtc();
    this.role = "host";
    this.roomMode = input.mode;
    this.playerId = input.playerId;
    this.name = input.name;
    this.vehicleId = input.vehicleId;
    this.color = input.color;
    const room = createLocalRoom({
      playerId: input.playerId,
      sessionId: this.sessionId,
      name: input.name,
      roomName: input.roomName,
      mode: input.mode,
      vehicleId: input.vehicleId,
      color: input.color,
    });
    this.roomCode = room.code;
    try {
      this.shareOffer = await this.createHotspotOffer();
    } catch (error) {
      removeLocalPlayer(room, input.playerId, true, this.sessionId);
      throw error;
    }
    this.connected = false;
    return hotspotRoomView(room);
  }

  async createHotspotOffer(): Promise<string> {
    this.requireRtc();
    if (this.role !== "host") throw new Error("hotspot_host_only");
    const room = this.currentRoom();
    if (room.players.size >= 8) throw new Error("hotspot_room_full");
    const token = hotspotId();
    const pc = createHotspotPeerConnection();
    const channel = pc.createDataChannel("iran-drive-local", { ordered: true });
    channel.bufferedAmountLowThreshold = HOTSPOT_LOW_BUFFER_BYTES;
    const peer: HotspotPeer = { token, pc, channel };
    this.pendingPeers.set(token, peer);
    peer.inviteTimer = window.setTimeout(() => {
      peer.inviteTimer = undefined;
      if (this.pendingPeers.get(token) === peer) {
        this.pendingPeers.delete(token);
        peer.pc.close();
      }
    }, 180_000);
    channel.onmessage = (event) => void this.onHostMessage(peer, event.data);
    channel.onclose = () => this.onHostPeerClosed(peer);
    this.watchHostPeerConnection(peer);
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc);
      const description = pc.localDescription;
      if (!description?.sdp) throw new Error("hotspot_offer_failed");
      if (!description.sdp.includes("a=candidate:")) throw new Error("hotspot_no_local_candidates");
      this.shareOffer = JSON.stringify({
        kind: "iran-drive-hotspot-offer",
        version: 1,
        token,
        room: {
          code: room.code,
          name: room.name,
          mode: room.mode,
          hostId: room.hostId,
          hostName: room.hostName,
        },
        host: { id: this.playerId, name: this.name, vehicleId: this.vehicleId, color: this.color },
        description: { type: description.type, sdp: description.sdp },
      } satisfies HotspotOffer);
      return this.shareOffer;
    } catch (error) {
      if (peer.inviteTimer !== undefined) window.clearTimeout(peer.inviteTimer);
      peer.inviteTimer = undefined;
      this.pendingPeers.delete(token);
      pc.close();
      throw error;
    }
  }

  async acceptHotspotAnswer(raw: string): Promise<RoomView> {
    if (this.role !== "host") throw new Error("hotspot_host_only");
    const answer = parseSignal<HotspotAnswer>(raw, "iran-drive-hotspot-answer");
    if (answer.code !== this.roomCode || typeof answer.token !== "string") throw new Error("hotspot_answer_wrong_room");
    const peer = this.pendingPeers.get(answer.token);
    if (!peer) throw new Error("hotspot_invite_expired");
    if (peer.accepting) throw new Error("hotspot_answer_already_processing");
    if (answer.description?.type !== "answer" || typeof answer.description.sdp !== "string") {
      throw new Error("invalid_hotspot_answer");
    }
    if (
      !answer.guest ||
      typeof answer.guest.id !== "string" || answer.guest.id.length < 1 || answer.guest.id.length > 48 ||
      typeof answer.guest.sessionId !== "string" || answer.guest.sessionId.length < 1 || answer.guest.sessionId.length > 64
    ) {
      throw new Error("invalid_hotspot_player");
    }
    if (answer.guest.id === this.playerId) throw new Error("hotspot_duplicate_player");
    peer.expectedPlayerId = answer.guest.id;
    peer.expectedSessionId = answer.guest.sessionId;
    peer.accepting = true;
    try {
      await peer.pc.setRemoteDescription(answer.description);
      await waitForOpen(peer.channel, 20_000);
      const started = Date.now();
      while (!peer.playerId && Date.now() - started < 5_000) {
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      }
      if (!peer.playerId) throw new Error("hotspot_player_handshake_timeout");
      if (peer.inviteTimer !== undefined) {
        window.clearTimeout(peer.inviteTimer);
        peer.inviteTimer = undefined;
      }
      this.pendingPeers.delete(answer.token);
      this.peers.set(answer.token, peer);
      this.connected = true;
      if (this.currentRoom().players.size < 8) {
        try { await this.createHotspotOffer(); } catch { /* the connected player remains joined */ }
      }
      return hotspotRoomView(this.currentRoom());
    } catch (error) {
      if (peer.inviteTimer !== undefined) {
        window.clearTimeout(peer.inviteTimer);
        peer.inviteTimer = undefined;
      }
      this.pendingPeers.delete(answer.token);
      peer.pc.close();
      throw error;
    } finally {
      peer.accepting = false;
    }
  }

  async joinRoom(rawOffer: string, payload: { playerId: string; name: string; vehicleId: string; color: string }): Promise<RoomView> {
    this.requireRtc();
    const offer = parseSignal<HotspotOffer>(rawOffer, "iran-drive-hotspot-offer");
    if (
      !offer.room ||
      typeof offer.room.code !== "string" || !/^[A-Z0-9]{4,8}$/.test(offer.room.code) ||
      (offer.room.mode !== "follow" && offer.room.mode !== "hns") ||
      typeof offer.token !== "string" || offer.token.length < 8 || offer.token.length > 128 ||
      !offer.host || typeof offer.host.id !== "string" || !offer.host.id ||
      typeof offer.host.name !== "string" ||
      offer.description?.type !== "offer" || typeof offer.description.sdp !== "string"
    ) {
      throw new Error("invalid_hotspot_offer");
    }
    this.role = "guest";
    this.roomCode = offer.room.code;
    this.roomMode = offer.room.mode;
    this.playerId = payload.playerId;
    this.name = payload.name;
    this.vehicleId = payload.vehicleId;
    this.color = payload.color;
    const pc = createHotspotPeerConnection();
    const peer: HotspotPeer = { token: offer.token, pc, channel: null as unknown as RTCDataChannel };
    this.guestPeer = peer;
    pc.ondatachannel = (event) => {
      peer.channel = event.channel;
      peer.channel.bufferedAmountLowThreshold = HOTSPOT_LOW_BUFFER_BYTES;
      peer.channel.onopen = () => {
        // A transport connection is not a room membership until the host
        // acknowledges the guest's identity with hello_ok.
        this.connected = false;
        try {
          sendHotspot(peer.channel, {
            type: "hello",
            playerId: this.playerId,
            sessionId: this.sessionId,
            name: this.name,
            vehicleId: this.vehicleId,
            color: this.color,
          });
        } catch { this.connected = false; }
      };
      peer.channel.onmessage = (message) => this.onGuestMessage(message.data);
      peer.channel.onclose = () => {
        this.clearPeerTimers(peer);
        this.connected = false;
        this.guestApproved = false;
        this.rejectWaiters("hotspot_connection_closed");
      };
    };
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === "connected" || state === "connecting") {
        if (peer.disconnectTimer !== undefined) window.clearTimeout(peer.disconnectTimer);
        peer.disconnectTimer = undefined;
        if (state === "connected" && this.guestApproved) {
          this.connected = true;
          this.lastError = null;
        }
        return;
      }
      if (state === "disconnected") {
        this.connected = false;
        if (peer.disconnectTimer === undefined) {
          peer.disconnectTimer = window.setTimeout(() => {
            peer.disconnectTimer = undefined;
            if (pc.connectionState === "disconnected") {
              this.lastError = "hotspot_link_lost";
              this.clearPeerTimers(peer);
              pc.close();
              this.rejectWaiters("hotspot_link_lost");
            }
          }, HOTSPOT_DISCONNECT_GRACE_MS);
        }
        return;
      }
      if (state === "failed" || state === "closed") {
        this.clearPeerTimers(peer);
        this.connected = false;
        this.guestApproved = false;
        this.lastError = "hotspot_connection_closed";
        this.rejectWaiters("hotspot_connection_closed");
      }
    };
    try {
      await pc.setRemoteDescription(offer.description);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIceGathering(pc);
      const description = pc.localDescription;
      if (!description?.sdp) throw new Error("hotspot_answer_failed");
      if (!description.sdp.includes("a=candidate:")) throw new Error("hotspot_no_local_candidates");
      this.shareAnswer = JSON.stringify({
        kind: "iran-drive-hotspot-answer",
        version: 1,
        token: offer.token,
        code: offer.room.code,
        guest: {
          id: payload.playerId,
          name: payload.name,
          vehicleId: payload.vehicleId,
          color: payload.color,
          sessionId: this.sessionId,
        },
        description: { type: description.type, sdp: description.sdp },
      } satisfies HotspotAnswer);
      // A guest may never receive the host's approval; expire the unused peer.
      peer.inviteTimer = window.setTimeout(() => {
        peer.inviteTimer = undefined;
        if (this.guestPeer === peer && !this.connected) {
          this.lastError = "hotspot_invite_expired";
          peer.pc.close();
          this.rejectWaiters("hotspot_invite_expired");
        }
      }, 180_000);
      this.connected = false;
      return {
        code: offer.room.code,
        mode: offer.room.mode,
        name: offer.room.name,
        phase: "lobby",
        hostId: offer.room.hostId,
        round: 0,
        result: null,
        phaseEndsAt: 0,
        players: [
          { id: offer.host.id, name: offer.host.name, vehicleId: offer.host.vehicleId, color: offer.host.color, role: "seeker", found: false },
          { id: payload.playerId, name: payload.name, vehicleId: payload.vehicleId, color: payload.color, role: "hider", found: false },
        ],
      };
    } catch (error) {
      pc.close();
      this.guestPeer = null;
      throw error;
    }
  }

  private async onHostMessage(peer: HotspotPeer, raw: unknown) {
    if (typeof raw !== "string") return;
    if (raw.length > 256 * 1024) return;
    let message: HotspotMessage;
    try { message = JSON.parse(raw) as HotspotMessage; } catch { return; }
    if (peer.playerId && peer.sessionId) {
      if (this.handlePeerPing(peer, message)) {
        const room = getLocalRoom(this.roomCode);
        const player = room?.players.get(peer.playerId);
        if (player && player.sessionId === peer.sessionId) {
          player.lastSeen = Date.now();
          if (room) room.lastActivity = player.lastSeen;
        }
        return;
      }
      this.notePeerMessage(peer);
    }
    if (message.type === "hello") {
      const room = getLocalRoom(this.roomCode);
      if (!room || typeof message.playerId !== "string" || typeof message.sessionId !== "string") return;
      if (
        message.playerId === this.playerId ||
        (peer.expectedPlayerId && peer.expectedPlayerId !== message.playerId) ||
        (peer.expectedSessionId && peer.expectedSessionId !== message.sessionId) ||
        [...this.peers.values()].some((other) => other !== peer && other.playerId === message.playerId)
      ) {
        try { sendHotspot(peer.channel, { type: "hello_error", error: "hotspot_duplicate_player" }); } catch { /* closed */ }
        return;
      }
      const result = addLocalPlayer(room, {
        id: message.playerId,
        sessionId: message.sessionId,
        name: message.name ?? "Driver",
        vehicleId: message.vehicleId ?? "peugeot_206",
        color: message.color ?? "#e2e8f0",
      });
      if (!result.ok) {
        try { sendHotspot(peer.channel, { type: "hello_error", error: result.error ?? "cannot_join" }); } catch { /* closed */ }
        return;
      }
      peer.playerId = message.playerId;
      peer.sessionId = message.sessionId;
      peer.joined = true;
      if (peer.inviteTimer !== undefined) {
        window.clearTimeout(peer.inviteTimer);
        peer.inviteTimer = undefined;
      }
      this.peers.set(peer.token, peer);
      this.pendingPeers.delete(peer.token);
      this.connected = true;
      this.startPeerHeartbeat(peer, () => {
        try { peer.channel.close(); } catch { /* already closed */ }
        try { peer.pc.close(); } catch { /* already closed */ }
        this.onHostPeerClosed(peer);
      });
      try { sendHotspot(peer.channel, { type: "hello_ok", room: hotspotRoomView(room) }); } catch { /* guest will retry */ }
      return;
    }
    if (!peer.playerId || !peer.sessionId) return;
    if (message.type === "sync_req" && message.requestId && message.body) {
      if (message.body.playerId !== peer.playerId || message.body.sessionId !== peer.sessionId) return;
      const result = syncLocalRoom(this.roomCode, message.body);
      try { sendHotspot(peer.channel, { type: "sync_res", requestId: message.requestId, result: result ?? undefined }); } catch { /* peer left */ }
      return;
    }
    if (message.type === "action_req" && message.requestId && message.action) {
      const room = getLocalRoom(this.roomCode);
      if (!room) return;
      if (message.playerId !== peer.playerId || message.sessionId !== peer.sessionId) return;
      let error: string | undefined;
      if (message.action === "leave") {
        removeLocalPlayer(room, peer.playerId, true, peer.sessionId);
        this.peers.delete(peer.token);
        try { sendHotspot(peer.channel, { type: "action_res", requestId: message.requestId, room: hotspotRoomView(room) }); } catch { /* leaving */ }
        window.setTimeout(() => peer.pc.close(), 120);
        return;
      }
      if (peer.playerId !== room.hostId) error = "only_host";
      else {
        const started = startLocalRound(room);
        if (!started.ok) error = started.error;
      }
      try { sendHotspot(peer.channel, { type: "action_res", requestId: message.requestId, room: hotspotRoomView(room), error }); } catch { /* peer left */ }
    }
  }

  private onGuestMessage(raw: unknown) {
    if (typeof raw !== "string" || raw.length > 256 * 1024) return;
    let message: HotspotMessage;
    try { message = JSON.parse(raw) as HotspotMessage; } catch { return; }
    const peer = this.guestPeer;
    if (peer && peer.channel?.readyState === "open" && this.handlePeerPing(peer, message)) return;
    if (peer) this.notePeerMessage(peer);
    if (message.type === "hello_ok") {
      if (this.guestPeer?.inviteTimer !== undefined) {
        window.clearTimeout(this.guestPeer.inviteTimer);
        this.guestPeer.inviteTimer = undefined;
      }
      this.connected = true;
      this.guestApproved = true;
      this.lastError = null;
      if (this.guestPeer) {
        this.guestPeer.joined = true;
        this.startPeerHeartbeat(this.guestPeer, () => {
          this.connected = false;
          this.guestApproved = false;
          this.lastError = "hotspot_link_lost";
          try { this.guestPeer?.channel.close(); } catch { /* already closed */ }
          try { this.guestPeer?.pc.close(); } catch { /* already closed */ }
          this.rejectWaiters("hotspot_link_lost");
        });
      }
      return;
    }
    if (message.type === "hello_error") {
      if (this.guestPeer?.inviteTimer !== undefined) {
        window.clearTimeout(this.guestPeer.inviteTimer);
        this.guestPeer.inviteTimer = undefined;
      }
      this.connected = false;
      this.guestApproved = false;
      this.lastError = message.error ?? "hotspot_join_failed";
      if (this.guestPeer) this.clearPeerTimers(this.guestPeer);
      try { this.guestPeer?.pc.close(); } catch { /* already closed */ }
      return;
    }
    if (message.type === "sync_res" && message.requestId) {
      const finish = this.syncWaiters.get(message.requestId);
      if (finish) {
        this.syncWaiters.delete(message.requestId);
        finish(message.result ?? null);
      }
      return;
    }
    if (message.type === "action_res" && message.requestId) {
      const finish = this.actionWaiters.get(message.requestId);
      if (finish && message.room) {
        this.actionWaiters.delete(message.requestId);
        if (message.error) {
          this.lastError = message.error;
          finish.reject(new Error(message.error));
        } else finish.resolve(message.room);
      }
    }
    if (message.type === "host_closed") {
      this.connected = false;
      this.guestApproved = false;
      if (this.guestPeer) this.clearPeerTimers(this.guestPeer);
      this.rejectWaiters("hotspot_host_closed");
      try { this.guestPeer?.pc.close(); } catch { /* already closed */ }
    }
  }

  private onHostPeerClosed(peer: HotspotPeer) {
    this.clearPeerTimers(peer);
    this.pendingPeers.delete(peer.token);
    this.peers.delete(peer.token);
    if (peer.playerId && peer.sessionId) {
      const room = getLocalRoom(this.roomCode);
      if (room) removeLocalPlayer(room, peer.playerId, true, peer.sessionId);
    }
    this.connected = this.peers.size > 0;
  }

  private rejectWaiters(reason: string) {
    for (const [id, finish] of this.syncWaiters) {
      this.syncWaiters.delete(id);
      finish(null);
    }
    for (const [id, finish] of this.actionWaiters) {
      this.actionWaiters.delete(id);
      this.lastError = reason;
      finish.reject(new Error(reason));
    }
  }

  async action(
    action: "join" | "start" | "leave" | "restart",
    payload: { playerId?: string; name?: string; vehicleId?: string; color?: string },
  ): Promise<RoomView> {
    if (action === "join") throw new Error("use_join_invite");
    if (this.role === "host") {
      const room = this.currentRoom();
      if (payload.playerId && payload.playerId !== this.playerId) throw new Error("session_invalid");
      if (action === "leave") {
        removeLocalPlayer(room, this.playerId, true, this.sessionId);
        for (const peer of this.peers.values()) {
          try { sendHotspot(peer.channel, { type: "host_closed" }); } catch { /* peer gone */ }
          this.clearPeerTimers(peer);
          peer.pc.close();
        }
        for (const peer of this.pendingPeers.values()) {
          this.clearPeerTimers(peer);
          peer.pc.close();
        }
        this.peers.clear();
        this.pendingPeers.clear();
        this.connected = false;
        return hotspotRoomView(room);
      }
      const started = startLocalRound(room);
      if (!started.ok) throw new Error(started.error ?? "cannot_start");
      return hotspotRoomView(room);
    }
    const peer = this.guestPeer;
    if (!this.connected || !peer?.channel || peer.channel.readyState !== "open") throw new Error("hotspot_not_connected");
    const requestId = `a${++this.requestCounter}`;
    return new Promise<RoomView>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.actionWaiters.delete(requestId);
        reject(new Error("hotspot_action_timeout"));
      }, 5_000);
      this.actionWaiters.set(requestId, {
        resolve: (value) => { window.clearTimeout(timer); resolve(value); },
        reject: (error) => { window.clearTimeout(timer); reject(error); },
      });
      try {
        sendHotspot(peer.channel, {
          type: "action_req",
          requestId,
          action: action === "restart" ? "restart" : action,
          playerId: this.playerId,
          sessionId: this.sessionId,
        });
      } catch (error) {
        window.clearTimeout(timer);
        this.actionWaiters.delete(requestId);
        reject(error);
      }
    });
  }

  async sync(state: NetSelfState, collision: CollisionReport | null): Promise<SyncResponse | null> {
    const body: LocalSyncBody = {
      playerId: this.playerId,
      sessionId: this.sessionId,
      name: this.name,
      vehicleId: this.vehicleId,
      color: this.color,
      state: { ...state, seq: ++this.lanSeq },
      collision: collision ?? undefined,
    };
    if (this.role === "host") {
      const result = syncLocalRoom(this.roomCode, body);
      this.connected = this.peers.size > 0;
      return result as SyncResponse | null;
    }
    const peer = this.guestPeer;
    if (!this.connected || !peer?.channel || peer.channel.readyState !== "open" || this.syncInFlight) return null;
    const requestId = `s${++this.requestCounter}`;
    this.syncInFlight = true;
    return new Promise((resolve) => {
      const started = performance.now();
      const markMiss = (reason?: string) => {
        this.syncMisses += 1;
        if (reason) this.lastError = reason;
        if (this.syncMisses >= 3) this.connected = false;
      };
      const timer = window.setTimeout(() => {
        this.syncWaiters.delete(requestId);
        this.syncInFlight = false;
        markMiss("hotspot_sync_timeout");
        resolve(null);
      }, 2_500);
      this.syncWaiters.set(requestId, (value) => {
        window.clearTimeout(timer);
        this.syncInFlight = false;
        this.latency = Math.max(0, Math.round(performance.now() - started));
        if (value) {
          this.syncMisses = 0;
          this.connected = true;
          this.lastError = null;
        } else {
          markMiss("hotspot_sync_unavailable");
        }
        resolve(value);
      });
      try {
        sendHotspot(peer.channel, { type: "sync_req", requestId, body });
      } catch (error) {
        window.clearTimeout(timer);
        this.syncWaiters.delete(requestId);
        this.syncInFlight = false;
        markMiss(error instanceof Error ? error.message : "hotspot_send_failed");
        resolve(null);
      }
    });
  }

  disposeHotspot() {
    if (this.guestPeer) this.clearPeerTimers(this.guestPeer);
    try { this.guestPeer?.pc.close(); } catch { /* already closed */ }
    for (const peer of this.peers.values()) {
      this.clearPeerTimers(peer);
      peer.pc.close();
    }
    for (const peer of this.pendingPeers.values()) {
      this.clearPeerTimers(peer);
      peer.pc.close();
    }
    this.peers.clear();
    this.pendingPeers.clear();
    this.guestPeer = null;
    this.connected = false;
    this.guestApproved = false;
    this.syncInFlight = false;
    this.syncMisses = 0;
    this.rejectWaiters("hotspot_disposed");
  }
}
