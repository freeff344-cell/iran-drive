"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GameEngine, type HudState } from "@/game/engine";
import { GameAudio } from "@/game/audio";
import { HotspotNetClient, type NetClient, type SyncResponse } from "@/game/net";
import { GameHud } from "@/components/GameHud";
import {
  CustomizeScreen,
  GarageScreen,
  MainMenu,
  MultiplayerScreen,
  MissionsScreen,
  SettingsScreen,
  type LobbyRoom,
  type MissionCard,
} from "@/components/Menus";
import { DEFAULT_SETTINGS, normalizeSettings, type GameSettings } from "@/lib/settings";
import {
  defaultCustomization,
  normalizeCustomization,
  type Customization,
} from "@/lib/customization";
import { getVehicle } from "@/lib/vehicles";
import { SPAWNS, getWorld } from "@/lib/world";
import { formatNumber, makeT, type Lang, type TKey } from "@/lib/i18n";

type Screen = "menu" | "garage" | "customize" | "settings" | "multiplayer" | "missions" | "drive";

type LocalProgress = {
  coins: number;
  infiniteMoney: boolean;
  drivenMeters: number;
  topSpeed: number;
  claimedMissions: string[];
};

const DEFAULT_PROGRESS: LocalProgress = {
  coins: 0,
  infiniteMoney: false,
  drivenMeters: 0,
  topSpeed: 0,
  claimedMissions: [],
};

function makeId(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    /* ignore */
  }
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function GameApp() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const audioRef = useRef<GameAudio | null>(null);
  const netRef = useRef<HotspotNetClient | null>(null);
  const profileIdRef = useRef<string>("");
  const enteringRef = useRef(false);
  const multiplayerBusyRef = useRef(false);
  const multiplayerOperationRef = useRef(0);
  const screenRef = useRef<Screen>("menu");
  const lastHudPositionRef = useRef<{ x: number; z: number } | null>(null);

  const [screen, setScreen] = useState<Screen>("menu");
  const [name, setName] = useState("Driver");
  const [lang, setLang] = useState<Lang>("fa");
  const [vehicleId, setVehicleId] = useState("peugeot_206");
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [garage, setGarage] = useState<Record<string, Customization>>({});
  const [secrets, setSecrets] = useState<string[]>([]);
  const [hud, setHud] = useState<HudState | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hotspotOffer, setHotspotOffer] = useState("");
  const [hotspotAnswer, setHotspotAnswer] = useState("");
  const [lobbyRoom, setLobbyRoom] = useState<LobbyRoom | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [progressReady, setProgressReady] = useState(false);
  const [progress, setProgress] = useState<LocalProgress>(DEFAULT_PROGRESS);

  screenRef.current = screen;

  const t = useMemo(() => makeT(lang), [lang]);
  const spec = useMemo(() => getVehicle(vehicleId), [vehicleId]);
  const cust = useMemo(
    () => normalizeCustomization(garage[vehicleId] ?? defaultCustomization(spec), spec),
    [garage, vehicleId, spec],
  );
  const custKey = JSON.stringify(cust);

  // latest-value refs for the engine callbacks
  const settingsRef = useRef(settings);
  const custRef = useRef(cust);
  const vehicleRef = useRef(vehicleId);
  const langRef = useRef(lang);
  const nameRef = useRef(name);
  settingsRef.current = settings;
  custRef.current = cust;
  vehicleRef.current = vehicleId;
  langRef.current = lang;
  nameRef.current = name;

  const pushToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list.slice(-3), { id, text }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((x) => x.id !== id));
    }, 2800);
  }, []);

  const onToastRef = useRef<(key: string) => void>(() => undefined);
  onToastRef.current = (key: string) => {
    const tr = makeT(langRef.current);
    if (key.startsWith("camera:")) {
      const map: Record<string, TKey> = {
        chase: "cameraChase",
        near: "cameraNear",
        hood: "cameraHood",
        cockpit: "cameraCockpit",
      };
      pushToast(tr(map[key.slice(7)] ?? "camera"));
      return;
    }
    pushToast(tr(key as TKey));
  };

  const onHudRef = useRef<(h: HudState) => void>(() => undefined);
  onHudRef.current = (h: HudState) => {
    setHud(h);
    if (screenRef.current !== "drive") {
      lastHudPositionRef.current = null;
      return;
    }
    const previous = lastHudPositionRef.current;
    if (previous) {
      const delta = Math.hypot(h.x - previous.x, h.z - previous.z);
      // Ignore large teleports/resets so they cannot complete distance missions.
      if (Number.isFinite(delta) && delta > 0.02 && delta < 20) {
        setProgress((current) => ({
          ...current,
          drivenMeters: current.drivenMeters + delta,
          topSpeed: Math.max(current.topSpeed, h.speed),
        }));
      }
    } else {
      setProgress((current) => ({ ...current, topSpeed: Math.max(current.topSpeed, h.speed) }));
    }
    lastHudPositionRef.current = { x: h.x, z: h.z };
  };

  const onSecretRef = useRef<(id: string) => void>(() => undefined);
  onSecretRef.current = (id: string) => {
    const world = getWorld();
    const secret = world.secrets.find((s) => s.id === id);
    setSecrets((list) => (list.includes(id) ? list : [...list, id]));
    if (secret) {
      pushToast(`${langRef.current === "fa" ? secret.nameFa : secret.name} ✓`);
    }
  };

  /* ---------------------------------------- offline local progression */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("irandrive:progress:v1");
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LocalProgress> & { secrets?: string[] };
        setProgress({
          coins: Number.isFinite(parsed.coins) ? Math.max(0, Number(parsed.coins)) : 0,
          infiniteMoney: parsed.infiniteMoney === true,
          drivenMeters: Number.isFinite(parsed.drivenMeters) ? Math.max(0, Number(parsed.drivenMeters)) : 0,
          topSpeed: Number.isFinite(parsed.topSpeed) ? Math.max(0, Number(parsed.topSpeed)) : 0,
          claimedMissions: Array.isArray(parsed.claimedMissions) ? parsed.claimedMissions.filter((x): x is string => typeof x === "string") : [],
        });
        if (Array.isArray(parsed.secrets)) setSecrets(parsed.secrets.filter((x): x is string => typeof x === "string"));
      }
    } catch {
      // Local progress is optional; the game starts with a fresh local save.
    } finally {
      setProgressReady(true);
    }
  }, []);

  useEffect(() => {
    if (!progressReady) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          "irandrive:progress:v1",
          JSON.stringify({ ...progress, secrets }),
        );
      } catch {
        // Storage can be unavailable in private browsing or when device storage is full.
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [progressReady, progress, secrets]);

  /* ------------------------------------------------------------ profile */
  useEffect(() => {
    let id = "";
    try {
      id = window.localStorage.getItem("irandrive:profileId") ?? "";
    } catch {
      /* ignore */
    }
    if (!id) {
      id = makeId();
      try {
        window.localStorage.setItem("irandrive:profileId", id);
      } catch {
        /* ignore */
      }
    }
    profileIdRef.current = id;
    // Hydrate local profile first so single-player settings survive without internet.
    try {
      const localProfileRaw = window.localStorage.getItem("irandrive:profile:v1");
      if (localProfileRaw) {
        const localProfile = JSON.parse(localProfileRaw) as {
          name?: string; language?: string; vehicleId?: string; settings?: unknown;
        };
        if (typeof localProfile.name === "string") setName(localProfile.name);
        if (localProfile.language === "en" || localProfile.language === "fa") setLang(localProfile.language);
        if (typeof localProfile.vehicleId === "string") setVehicleId(localProfile.vehicleId);
        if (localProfile.settings) setSettings(normalizeSettings(localProfile.settings));
      }
      const localGarageRaw = window.localStorage.getItem("irandrive:garage:v1");
      if (localGarageRaw) {
        const localGarage = JSON.parse(localGarageRaw) as Record<string, unknown>;
        const map: Record<string, Customization> = {};
        for (const [id, value] of Object.entries(localGarage)) {
          const vehicle = getVehicle(id);
          map[id] = normalizeCustomization(value, vehicle);
        }
        setGarage(map);
      }
    } catch {
      // Ignore corrupt local save data and continue with defaults.
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/profile?id=${encodeURIComponent(id)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (data.profile) {
          setName(data.profile.name || "Driver");
          setLang(data.profile.language === "en" ? "en" : "fa");
          setVehicleId(data.profile.vehicleId || "peugeot_206");
          setSettings(normalizeSettings(data.profile.settings));
          const map: Record<string, Customization> = {};
          for (const entry of data.garage ?? []) {
            const s = getVehicle(entry.vehicleId);
            map[entry.vehicleId] = normalizeCustomization(entry.customization, s);
          }
          setGarage(map);
          const st = data.profile.stats as { secrets?: string[] } | undefined;
          if (st?.secrets?.length) setSecrets(st.secrets);
        } else {
          await fetch("/api/profile", {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              id,
              name: "Driver",
              language: "fa",
              vehicleId: "peugeot_206",
              settings: DEFAULT_SETTINGS,
              stats: { secrets: [] },
            }),
          });
        }
      } catch {
        /* offline is fine: the game still runs */
      } finally {
        if (!cancelled) setProfileReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* --------------------------------------------------- persist profile */
  useEffect(() => {
    if (!profileReady) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          "irandrive:profile:v1",
          JSON.stringify({ name, language: lang, vehicleId, settings }),
        );
      } catch {
        // Keep playing if local storage is unavailable.
      }
      void fetch("/api/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: profileIdRef.current,
          name,
          language: lang,
          vehicleId,
          settings,
          stats: { secrets },
        }),
      }).catch(() => undefined);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [profileReady, name, lang, vehicleId, settings, secrets]);

  /* ---------------------------------------------------- persist garage */
  useEffect(() => {
    if (!profileReady || !profileIdRef.current) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem("irandrive:garage:v1", JSON.stringify(garage));
      } catch {
        // Local save is best-effort on devices with restricted storage.
      }
      void fetch("/api/garage", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          profileId: profileIdRef.current,
          vehicleId,
          customization: custRef.current,
        }),
      }).catch(() => undefined);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [profileReady, vehicleId, custKey, garage]);

  /* ------------------------------------------------------- create engine */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const audio = new GameAudio();
    audioRef.current = audio;
    const engine = new GameEngine({
      canvas,
      minimapCanvas: null,
      settings: settingsRef.current,
      vehicleId: vehicleRef.current,
      customization: custRef.current,
      audio,
      onHud: (h) => onHudRef.current(h),
      onToast: (key) => onToastRef.current(key),
      onSecret: (id) => onSecretRef.current(id),
    });
    engineRef.current = engine;
    engine.setMode("showroom");
    return () => {
      engine.dispose();
      audio.dispose();
      engineRef.current = null;
    };
  }, []);

  /* ---------------------------------------------------- engine settings */
  useEffect(() => {
    engineRef.current?.setSettings(settings);
    engineRef.current?.input && (engineRef.current.input.tilt = 0);
  }, [settings]);

  useEffect(() => {
    engineRef.current?.setVehicle(vehicleId, custRef.current);
  }, [vehicleId, custKey]);

  useEffect(() => {
    engineRef.current?.setMinimapCanvas(screen === "drive" ? minimapRef.current : null);
  }, [screen]);

  /* keep the showroom car visible above the sheets on phones */
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const compact =
      typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
    if (screen !== "drive" && compact) engine.setShowroomFraming(-1.05, 1.35);
    else engine.setShowroomFraming(0, 1);
  }, [screen]);

  /* ----------------------------------------------------- tilt steering */
  useEffect(() => {
    if (settings.steeringMode !== "tilt") return;
    const handler = (e: DeviceOrientationEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      const gamma = e.gamma ?? 0;
      const norm = Math.max(-1, Math.min(1, gamma / 22));
      engine.input.tilt = Math.abs(norm) < 0.08 ? 0 : norm;
    };
    window.addEventListener("deviceorientation", handler);
    return () => window.removeEventListener("deviceorientation", handler);
  }, [settings.steeringMode]);

  /* --------------------------------------------------------- game flow */
  const enterWorld = useCallback(
    (opts: { net: NetClient | null; spawn: { x: number; z: number; yaw: number } }) => {
      const engine = engineRef.current;
      if (!engine) return;
      void audioRef.current?.start();
      lastHudPositionRef.current = null;
      engine.startDrive({ spawn: opts.spawn, net: opts.net });
      setPaused(false);
      setScreen("drive");
    },
    [],
  );

  const startSingle = useCallback(() => {
    void audioRef.current?.start();
    setLoading(true);
    window.setTimeout(() => {
      enterWorld({ net: null, spawn: SPAWNS.city });
      setLoading(false);
    }, 60);
  }, [enterWorld]);

  const exitToMenu = useCallback(() => {
    // Invalidate in-flight create/join/start operations and never block the UI
    // while a leave request waits for an unavailable room server.
    multiplayerOperationRef.current += 1;
    multiplayerBusyRef.current = false;
    setBusy(false);
    const engine = engineRef.current;
    const net = netRef.current;
    lastHudPositionRef.current = null;
    engine?.stopDrive();
    engine?.setMode("showroom");
    engine?.setPaused(false);
    netRef.current = null;
    if (net) {
      void net.action("leave", { playerId: net.playerId })
        .catch(() => undefined)
        .finally(() => net.disposeHotspot());
    }
    setHotspotOffer("");
    setHotspotAnswer("");
    enteringRef.current = false;
    setLobbyRoom(null);
    setHud(null);
    setPaused(false);
    setLoading(false);
    setScreen("menu");
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setPaused(paused);
  }, [paused]);

  /* -------------------------------------------------------- multiplayer */
  const colorForPlayer = cust.paint;

  const createRoom = useCallback(
    async (roomName: string, mode: "follow" | "hns") => {
      if (multiplayerBusyRef.current) return;
      multiplayerBusyRef.current = true;
      const operation = ++multiplayerOperationRef.current;
      setBusy(true);
      setLobbyError(null);
      const net = new HotspotNetClient();
      try {
        const room = await net.createRoom({
          roomName,
          mode,
          playerId: profileIdRef.current,
          name: nameRef.current || "Driver",
          vehicleId: vehicleRef.current,
          color: colorForPlayer,
        });
        if (operation !== multiplayerOperationRef.current || screenRef.current !== "multiplayer") {
          void net.action("leave", { playerId: net.playerId })
            .catch(() => undefined)
            .finally(() => net.disposeHotspot());
          return;
        }
        netRef.current = net;
        setHotspotOffer(net.shareOffer);
        setHotspotAnswer("");
        setLobbyRoom({
          code: room.code,
          mode: room.mode,
          phase: room.phase,
          hostId: room.hostId,
          players: room.players.map((p) => ({
            id: p.id,
            name: p.name,
            vehicleId: p.vehicleId,
            color: p.color || colorForPlayer,
            role: p.role,
            found: p.found,
          })),
        });
      } catch (error) {
        if (operation === multiplayerOperationRef.current) {
          setLobbyError(error instanceof Error ? error.message : "create failed");
        }
      } finally {
        if (operation === multiplayerOperationRef.current) {
          multiplayerBusyRef.current = false;
          setBusy(false);
        }
      }
    },
    [colorForPlayer],
  );

  const joinRoom = useCallback(
    async (code: string) => {
      if (multiplayerBusyRef.current) return;
      multiplayerBusyRef.current = true;
      const operation = ++multiplayerOperationRef.current;
      setBusy(true);
      setLobbyError(null);
      const net = new HotspotNetClient();
      try {
        const room = await net.joinRoom(code, {
          playerId: profileIdRef.current,
          name: nameRef.current || "Driver",
          vehicleId: vehicleRef.current,
          color: colorForPlayer,
        });
        if (operation !== multiplayerOperationRef.current || screenRef.current !== "multiplayer") {
          net.disposeHotspot();
          return;
        }
        netRef.current = net;
        setHotspotAnswer(net.shareAnswer);
        setHotspotOffer("");
        setLobbyRoom({
          code: room.code,
          mode: room.mode,
          phase: room.phase,
          hostId: room.hostId,
          players: room.players.map((p) => ({
            id: p.id,
            name: p.name,
            vehicleId: p.vehicleId,
            color: p.color || colorForPlayer,
            role: p.role,
            found: p.found,
          })),
        });
      } catch (error) {
        if (operation === multiplayerOperationRef.current) {
          setLobbyError(
            error instanceof Error && error.message.includes("not_found")
              ? makeT(langRef.current)("roomClosed")
              : error instanceof Error
                ? error.message
                : "join failed",
          );
        }
      } finally {
        if (operation === multiplayerOperationRef.current) {
          multiplayerBusyRef.current = false;
          setBusy(false);
        }
      }
    },
    [colorForPlayer],
  );

  const acceptHotspotAnswer = useCallback(async (answer: string) => {
    const net = netRef.current;
    if (!net || multiplayerBusyRef.current) return;
    multiplayerBusyRef.current = true;
    setBusy(true);
    setLobbyError(null);
    try {
      const room = await net.acceptHotspotAnswer(answer);
      setHotspotOffer(net.shareOffer);
      setLobbyRoom({
        code: room.code,
        mode: room.mode,
        phase: room.phase,
        hostId: room.hostId,
        round: room.round,
        result: room.result,
        players: room.players.map((p) => ({
          id: p.id,
          name: p.name,
          vehicleId: p.vehicleId,
          color: p.color || colorForPlayer,
          role: p.role,
          found: p.found,
        })),
      });
    } catch (error) {
      setLobbyError(error instanceof Error ? error.message : "hotspot_connect_failed");
    } finally {
      multiplayerBusyRef.current = false;
      setBusy(false);
    }
  }, [colorForPlayer]);

  const createHotspotInvite = useCallback(async () => {
    const net = netRef.current;
    if (!net || multiplayerBusyRef.current) return;
    multiplayerBusyRef.current = true;
    setBusy(true);
    setLobbyError(null);
    try {
      setHotspotOffer(await net.createHotspotOffer());
    } catch (error) {
      setLobbyError(error instanceof Error ? error.message : "hotspot_invite_failed");
    } finally {
      multiplayerBusyRef.current = false;
      setBusy(false);
    }
  }, []);

  const startRoom = useCallback(async () => {
    const net = netRef.current;
    if (!net || multiplayerBusyRef.current) return;
    multiplayerBusyRef.current = true;
    const operation = ++multiplayerOperationRef.current;
    setBusy(true);
    try {
      await net.action("start", { playerId: net.playerId });
    } catch (error) {
      if (operation === multiplayerOperationRef.current) {
        setLobbyError(error instanceof Error ? error.message : "start failed");
      }
    } finally {
      if (operation === multiplayerOperationRef.current) {
        multiplayerBusyRef.current = false;
        setBusy(false);
      }
    }
  }, []);

  /* ---------------------------------------------- lobby polling + entry */
  useEffect(() => {
    if (screen !== "multiplayer" || !lobbyRoom) return;
    const net = netRef.current;
    if (!net) return;
    let cancelled = false;
    let timer: number | undefined;
    let entryTimer: number | undefined;
    let pollInFlight = false;

    const poll = async () => {
      if (cancelled || pollInFlight) return;
      pollInFlight = true;
      try {
        const res = await net.sync(
          { x: 0, y: 0, z: 0, yaw: 0, speed: 0, vx: 0, vz: 0, damage: 0, seq: 0 },
          null,
        );
        if (cancelled || !res) return;
        setLobbyRoom({
          code: res.room.code,
          mode: res.room.mode,
          phase: res.room.phase,
          hostId: res.room.hostId,
          round: res.room.round,
          result: res.room.result,
          players: [
            {
              id: res.self.id,
              name: nameRef.current || "Driver",
              vehicleId: vehicleRef.current,
              color: colorForPlayer,
              role: res.self.role,
              found: res.self.found,
            },
            ...res.players.map((p) => ({
              id: p.id,
              name: p.name,
              vehicleId: p.vehicleId,
              color: p.color,
              role: p.role,
              found: p.found,
            })),
          ],
        });

        if (res.room.phase === "hiding" || res.room.phase === "seeking") {
          if (!enteringRef.current) {
            enteringRef.current = true;
            setLoading(true);
            const isHider = res.room.mode === "hns" && res.self.role === "hider";
            // Spread players around the spawn point so follow mode does not
            // place every connected car at exactly the same coordinates.
            let seed = 0;
            for (let i = 0; i < res.self.id.length; i++) seed = (seed * 31 + res.self.id.charCodeAt(i)) >>> 0;
            const offsetX = ((seed % 9) - 4) * 2.8;
            const offsetZ = (((seed >>> 4) % 9) - 4) * 2.8;
            const baseSpawn = isHider ? SPAWNS.hider : SPAWNS.city;
            const spawn = { x: baseSpawn.x + offsetX, z: baseSpawn.z + offsetZ, yaw: baseSpawn.yaw };
            entryTimer = window.setTimeout(() => {
              if (cancelled) {
                enteringRef.current = false;
                setLoading(false);
                return;
              }
              enterWorld({ net, spawn });
              setLoading(false);
            }, 60);
          }
        }
      } finally {
        pollInFlight = false;
        // Schedule the next poll only after this request has finished: no overlapping sync calls.
        if (!cancelled && !enteringRef.current) {
          timer = window.setTimeout(() => void poll(), 900);
        }
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      if (entryTimer !== undefined) window.clearTimeout(entryTimer);
    };
  }, [screen, lobbyRoom?.code, enterWorld, colorForPlayer]);

  const missionCards: MissionCard[] = [
    {
      id: "drive-5km",
      title: lang === "fa" ? "رانندگی در مسیر طولانی" : "Long Drive",
      description: lang === "fa" ? "در مجموع ۵ کیلومتر رانندگی کن." : "Drive a total of 5 kilometres.",
      progress: Math.floor(progress.drivenMeters), target: 5000, reward: 500,
      claimed: progress.claimedMissions.includes("drive-5km"),
    },
    {
      id: "speed-200",
      title: lang === "fa" ? "سرعت‌گیر حرفه‌ای" : "Speed Hunter",
      description: lang === "fa" ? "با یکی از ماشین‌ها به سرعت ۲۰۰ کیلومتر بر ساعت برس." : "Reach 200 km/h in any vehicle.",
      progress: Math.floor(progress.topSpeed), target: 200, reward: 750,
      claimed: progress.claimedMissions.includes("speed-200"),
    },
    {
      id: "secrets-3",
      title: lang === "fa" ? "کاشف مکان‌های مخفی" : "Secret Explorer",
      description: lang === "fa" ? "سه مکان مخفی نقشه را کشف کن." : "Discover three hidden locations on the map.",
      progress: secrets.length, target: 3, reward: 1000,
      claimed: progress.claimedMissions.includes("secrets-3"),
    },
  ];

  const claimMission = useCallback((id: string) => {
    const mission = missionCards.find((entry) => entry.id === id);
    if (!mission || mission.progress < mission.target || mission.claimed) return;
    setProgress((current) => {
      if (current.claimedMissions.includes(id)) return current;
      return {
        ...current,
        claimedMissions: [...current.claimedMissions, id],
        coins: current.infiniteMoney ? 999999999 : current.coins + mission.reward,
      };
    });
    pushToast(lang === "fa" ? `${mission.reward} سکه جایزه گرفتی!` : `You earned ${mission.reward} coins!`);
  }, [missionCards, pushToast, lang]);

  const redeemMoneyCode = useCallback((code: string) => {
    if (code.trim() !== "Bazi AoOa") return false;
    setProgress((current) => ({ ...current, infiniteMoney: true, coins: 999999999 }));
    pushToast(lang === "fa" ? "پول بی‌نهایت فعال شد." : "Infinite money activated.");
    return true;
  }, [pushToast, lang]);

  /* ------------------------------------------------------------- render */
  const touchInput = engineRef.current?.input;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#05080d] text-slate-100">
      <div className="absolute inset-0">
        <canvas ref={canvasRef} className="block h-full w-full touch-none" />
      </div>

      {screen === "drive" && (
        <GameHud
          t={t}
          lang={lang}
          hud={hud}
          input={
            touchInput ?? { throttle: 0, brake: 0, steer: 0, handbrake: false, tilt: 0 }
          }
          minimapRef={minimapRef}
          paused={paused}
          toasts={toasts}
          manual={settings.transmission === "manual"}
          hints={settings.showHints}
          roomCode={hud?.room?.code ?? null}
          canRestart={
            !!hud?.room &&
            !!netRef.current &&
            hud.room.hostId === netRef.current.playerId &&
            (hud.room.phase === "ended" || hud.room.phase === "lobby")
          }
          onRestart={() => {
            const net = netRef.current;
            if (!net) return;
            void net.action("restart", { playerId: net.playerId }).catch(() => undefined);
            setPaused(false);
          }}
          onPause={() => setPaused(true)}
          onResume={() => setPaused(false)}
          onExit={() => void exitToMenu()}
          onReset={() => engineRef.current?.resetCar()}
          onCamera={() => engineRef.current?.cycleCamera()}
          onShift={(dir) => engineRef.current?.shift(dir)}
        />
      )}

      {screen === "menu" && (
        <MainMenu
          t={t}
          lang={lang}
          name={name}
          onName={setName}
          onLang={setLang}
          vehicleId={vehicleId}
          onPlay={startSingle}
          onGarage={() => setScreen("garage")}
          onCustomize={() => setScreen("customize")}
          onMultiplayer={() => {
            setLobbyError(null);
            setScreen("multiplayer");
          }}
          onSettings={() => setScreen("settings")}
          onMissions={() => setScreen("missions")}
          secrets={secrets.length}
        />
      )}

      {screen === "garage" && (
        <GarageScreen
          t={t}
          lang={lang}
          vehicleId={vehicleId}
          onSelect={setVehicleId}
          onBack={() => setScreen("menu")}
        />
      )}

      {screen === "customize" && (
        <CustomizeScreen
          t={t}
          lang={lang}
          vehicleId={vehicleId}
          customization={cust}
          onChange={(next) => setGarage((g) => ({ ...g, [vehicleId]: next }))}
          onBack={() => setScreen("menu")}
        />
      )}

      {screen === "settings" && (
        <SettingsScreen
          t={t}
          lang={lang}
          settings={settings}
          onChange={setSettings}
          onBack={() => setScreen("menu")}
        />
      )}

      {screen === "missions" && (
        <MissionsScreen
          lang={lang}
          coins={progress.coins}
          infiniteMoney={progress.infiniteMoney}
          missions={missionCards}
          onClaim={claimMission}
          onRedeem={redeemMoneyCode}
          onBack={() => setScreen("menu")}
        />
      )}

      {screen === "multiplayer" && (
        <MultiplayerScreen
          t={t}
          lang={lang}
          room={lobbyRoom}
          playerId={profileIdRef.current}
          busy={busy}
          error={lobbyError}
          hotspotOffer={hotspotOffer}
          hotspotAnswer={hotspotAnswer}
          onAcceptAnswer={(answer) => void acceptHotspotAnswer(answer)}
          onCreateInvite={() => void createHotspotInvite()}
          onCreate={(roomName, mode) => void createRoom(roomName, mode)}
          onJoin={(offer) => void joinRoom(offer)}
          onStart={() => void startRoom()}
          onLeave={() => void exitToMenu()}
          onBack={() => setScreen("menu")}
        />
      )}

      {screen !== "drive" && screen !== "menu" && (
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-slate-950/20" />
      )}

      {loading && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#05080d]/90">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-cyan-300/30 border-t-cyan-300" />
          <div className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-200">
            {t("loadingWorld")}
          </div>
          <div className="text-[11px] text-slate-400">
            {t("vehicle")}: {lang === "fa" ? spec.nameFa : spec.name}
          </div>
        </div>
      )}

      {screen === "menu" && (
        <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 text-center text-[10px] uppercase tracking-[0.3em] text-slate-500">
          {formatNumber(21, lang)} {t("garage")} · {t("multiplayer")}
        </div>
      )}
    </div>
  );
}
