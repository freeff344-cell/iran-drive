"use client";

import type { RefObject } from "react";
import { formatNumber, formatTime, type Lang, type TKey } from "@/lib/i18n";
import type { HudState } from "@/game/engine";

type T = (k: TKey) => string;

export interface TouchInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  tilt: number;
}

interface Props {
  t: T;
  lang: Lang;
  hud: HudState | null;
  input: TouchInput;
  minimapRef: RefObject<HTMLCanvasElement | null>;
  paused: boolean;
  toasts: { id: number; text: string }[];
  manual: boolean;
  hints: boolean;
  roomCode: string | null;
  canRestart: boolean;
  onRestart: () => void;
  onPause: () => void;
  onResume: () => void;
  onExit: () => void;
  onReset: () => void;
  onCamera: () => void;
  onShift: (dir: number) => void;
}

export function GameHud({
  t,
  lang,
  hud,
  input,
  minimapRef,
  paused,
  toasts,
  manual,
  hints,
  roomCode,
  canRestart,
  onRestart,
  onPause,
  onResume,
  onExit,
  onReset,
  onCamera,
  onShift,
}: Props) {
  const speed = hud?.speed ?? 0;
  const gear = hud?.gear ?? 1;
  const rpm = hud?.rpm ?? 0;
  const room = hud?.room ?? null;
  const hns = room?.mode === "hns";
  const phase = room?.phase ?? null;
  const timeLeft = room && room.phaseEndsAt > 0 ? Math.max(0, room.phaseEndsAt - Date.now()) : 0;
  const frozen = hud?.frozen ?? false;

  const hold = (apply: (v: number) => void, value: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      apply(value);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      apply(0);
    },
    onPointerCancel: () => apply(0),
    onLostPointerCapture: () => apply(0),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const rpmPct = Math.max(0, Math.min(1, (rpm - 800) / 6500));

  return (
    <div className="pointer-events-none absolute inset-0 select-none" dir="ltr">
      {/* ------------------------------------------------------ minimap */}
      <div className="absolute left-3 top-3 flex flex-col items-start gap-2">
        <div className="relative h-[150px] w-[150px] overflow-hidden rounded-full border border-cyan-300/40 bg-slate-950/70 shadow-[0_0_30px_-10px_rgba(34,211,238,0.8)] md:h-[190px] md:w-[190px]">
          <canvas ref={minimapRef} className="h-full w-full" />
        </div>
        <div className="flex flex-col gap-1 text-[10px] font-semibold uppercase tracking-wider">
          <span className="rounded-md bg-slate-950/70 px-2 py-1 text-cyan-200 ring-1 ring-white/10">
            {String(hud?.surface ?? "").toUpperCase()}
          </span>
          <span className="rounded-md bg-slate-950/70 px-2 py-1 text-slate-300 ring-1 ring-white/10">
            {t("altitude")} {formatNumber(hud?.altitude ?? 0, lang)} m
          </span>
          <span className="rounded-md bg-slate-950/70 px-2 py-1 text-amber-200 ring-1 ring-white/10">
            {t("explored")}: {formatNumber(hud?.secretsFound ?? 0, lang)}
          </span>
        </div>
      </div>

      {/* ------------------------------------------------ session status */}
      <div className="absolute right-3 top-3 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={onPause}
          className="pointer-events-auto rounded-xl bg-slate-950/75 px-3 py-2 text-xs font-bold uppercase tracking-wider text-white ring-1 ring-white/15 backdrop-blur"
        >
          ⏸ {t("paused")}
        </button>

        {room && (
          <div className="rounded-xl bg-slate-950/75 px-3 py-2 text-right text-[11px] text-slate-200 ring-1 ring-white/10 backdrop-blur">
            <div className="font-mono text-sm tracking-[0.2em] text-cyan-300">{room.code}</div>
            <div>{hns ? t("hideAndSeek") : t("followMode")}</div>
            <div className="text-slate-400">
              {t("players")}: {formatNumber(room.playerCount, lang)}
            </div>
            {hns && (
              <div className="mt-1">
                {phase === "hiding" && (
                  <span className="text-amber-300">
                    {t("hidingPhase")} {formatTime(timeLeft, lang)}
                  </span>
                )}
                {phase === "seeking" && (
                  <span className="text-emerald-300">
                    {t("seekingPhase")} {formatTime(timeLeft, lang)}
                  </span>
                )}
                {phase === "ended" && (
                  <span className="text-cyan-200">
                    {t("roundOver")}: {room.result === "hiders" ? t("hidersWin") : t("seekersWin")}
                  </span>
                )}
                {phase === "lobby" && <span className="text-slate-400">{t("waitingHost")}</span>}
              </div>
            )}
            <div className="mt-1 flex items-center justify-end gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${hud?.connected ? "bg-emerald-400" : "bg-red-500"}`}
              />
              <span className="text-slate-400">
                {hud?.connected ? `${t("connected")} · ${formatNumber(hud?.latency ?? 0, lang)}ms` : t("reconnecting")}
              </span>
            </div>
          </div>
        )}

        {hns && hud && (
          <div className="rounded-xl bg-slate-950/75 px-3 py-2 text-right text-[11px] ring-1 ring-white/10 backdrop-blur">
            <div className={hud.role === "seeker" ? "font-bold text-amber-300" : "font-bold text-emerald-300"}>
              {hud.role === "seeker" ? t("youAreSeeker") : t("youAreHider")}
            </div>
            {hud.role === "seeker" && phase === "seeking" && (
              <div className="mt-1 w-40">
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>{t("cold")}</span>
                  <span>{hud.proximity > 0.75 ? t("hot") : hud.proximity > 0.35 ? t("warm") : ""}</span>
                </div>
                <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.round(Math.max(0.02, hud.proximity) * 100)}%`,
                      background: "linear-gradient(90deg,#38bdf8,#f59e0b,#ef4444)",
                    }}
                  />
                </div>
              </div>
            )}
            {hud.found && hud.role === "hider" && (
              <div className="mt-1 text-red-300">{t("foundYou")}</div>
            )}
          </div>
        )}
      </div>

      {/* -------------------------------------------------------- toasts */}
      <div className="absolute left-1/2 top-4 flex w-[min(90%,520px)] -translate-x-1/2 flex-col items-center gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="rounded-full border border-cyan-300/30 bg-slate-950/85 px-4 py-1.5 text-center text-xs font-semibold text-cyan-100 shadow-lg backdrop-blur"
          >
            {toast.text}
          </div>
        ))}
        {frozen && !paused && (
          <div className="rounded-full border border-amber-300/40 bg-amber-500/20 px-4 py-1.5 text-center text-xs font-bold text-amber-100 backdrop-blur">
            {phase === "hiding" && hns ? t("freeze") : t("waitingHost")}
          </div>
        )}
      </div>

      {/* ------------------------------------------------ steering (left) */}
      <div className="absolute bottom-4 left-3 flex items-end gap-3 md:bottom-8 md:left-8">
        <button
          type="button"
          {...hold((v) => (input.steer = -v), 1)}
          className="pointer-events-auto h-24 w-24 touch-none rounded-full border border-white/20 bg-white/10 text-3xl font-black text-white/90 backdrop-blur-sm transition active:scale-95 active:bg-cyan-400/40 md:h-28 md:w-28"
        >
          ◀
        </button>
        <button
          type="button"
          {...hold((v) => (input.steer = v), 1)}
          className="pointer-events-auto h-24 w-24 touch-none rounded-full border border-white/20 bg-white/10 text-3xl font-black text-white/90 backdrop-blur-sm transition active:scale-95 active:bg-cyan-400/40 md:h-28 md:w-28"
        >
          ▶
        </button>
      </div>

      {/* -------------------------------------------------- speedometer */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-center md:bottom-8">
        <div className="rounded-2xl border border-white/10 bg-slate-950/70 px-5 py-2 backdrop-blur">
          <div className="flex items-end justify-center gap-2">
            <span className="font-mono text-4xl font-black leading-none text-white md:text-5xl">
              {formatNumber(Math.round(speed), lang)}
            </span>
            <span className="pb-1 text-[10px] uppercase tracking-widest text-slate-400">{t("kmh")}</span>
          </div>
          <div className="mt-1 flex items-center justify-center gap-2 text-[11px] text-slate-300">
            <span className="rounded bg-white/10 px-2 py-0.5 font-bold text-cyan-200">
              {gear === -1 ? "R" : formatNumber(gear, lang)}
            </span>
            {hud && hud.damage > 0.02 && (
              <span className="text-amber-300">
                {t("damage")} {formatNumber(hud.damage * 100, lang)}%
              </span>
            )}
          </div>
          <div className="mt-1.5 h-1.5 w-40 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full transition-all duration-100"
              style={{
                width: `${Math.round(rpmPct * 100)}%`,
                background:
                  rpmPct > 0.85 ? "linear-gradient(90deg,#f59e0b,#ef4444)" : "linear-gradient(90deg,#22d3ee,#3b82f6)",
              }}
            />
          </div>
        </div>
        {hints && (
          <div className="mt-2 hidden rounded-full bg-slate-950/60 px-3 py-1 text-[10px] text-slate-400 md:block">
            {t("hintsDrive")}
          </div>
        )}
      </div>

      {/* ----------------------------------------------------- pedals */}
      <div className="absolute bottom-4 right-3 flex flex-col items-end gap-2 md:bottom-8 md:right-8">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onReset}
            className="pointer-events-auto rounded-xl bg-slate-950/75 px-3 py-2 text-[11px] font-bold uppercase text-white ring-1 ring-white/15 backdrop-blur active:scale-95"
          >
            ⟲ {t("resetCar")}
          </button>
          <button
            type="button"
            onClick={onCamera}
            className="pointer-events-auto rounded-xl bg-slate-950/75 px-3 py-2 text-[11px] font-bold uppercase text-white ring-1 ring-white/15 backdrop-blur active:scale-95"
          >
            ⌖ {t("camera")}
          </button>
        </div>
        {manual && (
          <div className="flex gap-2">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                onShift(-1);
              }}
              className="pointer-events-auto h-12 w-16 touch-none rounded-xl bg-slate-950/75 text-sm font-black text-white ring-1 ring-white/15 backdrop-blur active:bg-cyan-400/40"
            >
              ▼
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                onShift(1);
              }}
              className="pointer-events-auto h-12 w-16 touch-none rounded-xl bg-slate-950/75 text-sm font-black text-white ring-1 ring-white/15 backdrop-blur active:bg-cyan-400/40"
            >
              ▲
            </button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <button
            type="button"
            {...{
              onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture?.(e.pointerId);
                input.handbrake = true;
              },
              onPointerUp: () => (input.handbrake = false),
              onPointerCancel: () => (input.handbrake = false),
              onLostPointerCapture: () => (input.handbrake = false),
            }}
            className="pointer-events-auto h-16 w-16 touch-none rounded-full border border-amber-300/40 bg-amber-500/20 text-[10px] font-bold uppercase text-amber-100 backdrop-blur active:scale-95 active:bg-amber-400/40 md:h-20 md:w-20"
          >
            {t("handbrake")}
          </button>
          <button
            type="button"
            {...hold((v) => (input.brake = v), 1)}
            className="pointer-events-auto h-20 w-20 touch-none rounded-full border border-red-300/40 bg-red-500/25 text-xs font-bold uppercase text-red-50 backdrop-blur active:scale-95 active:bg-red-400/50 md:h-24 md:w-24"
          >
            {t("brakeBtn")}
          </button>
          <button
            type="button"
            {...hold((v) => (input.throttle = v), 1)}
            className="pointer-events-auto h-24 w-24 touch-none rounded-full border border-emerald-300/40 bg-emerald-500/25 text-xs font-bold uppercase text-emerald-50 backdrop-blur active:scale-95 active:bg-emerald-400/50 md:h-28 md:w-28"
          >
            {t("gas")}
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------- paused */}
      {paused && (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm">
          <div className="w-[min(92%,380px)] space-y-3 rounded-3xl border border-white/10 bg-slate-950/80 p-5 text-center">
            <h2 className="text-xl font-black uppercase tracking-[0.25em] text-cyan-200">{t("paused")}</h2>
            {roomCode && (
              <p className="font-mono text-sm tracking-[0.3em] text-slate-300">{roomCode}</p>
            )}
            <p className="text-xs text-slate-400">{t("hintsDrive")}</p>
            {canRestart && (
              <button
                type="button"
                onClick={onRestart}
                className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 px-4 py-3 text-sm font-bold uppercase tracking-wider text-slate-950"
              >
                {t("startSession")}
              </button>
            )}
            <button
              type="button"
              onClick={onResume}
              className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-3 text-sm font-bold uppercase tracking-wider text-white"
            >
              {t("resume")}
            </button>
            <button
              type="button"
              onClick={onExit}
              className="w-full rounded-xl bg-red-500/15 px-4 py-3 text-sm font-bold uppercase tracking-wider text-red-200 ring-1 ring-red-400/40"
            >
              {t("exitToMenu")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
