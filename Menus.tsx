"use client";

import { useState } from "react";
import {
  FINISH_LABELS,
  INTERIOR_SWATCHES,
  MAX_LEVEL,
  PAINT_SWATCHES,
  RIM_SWATCHES,
  TIRE_LABELS,
  applyCustomization,
  defaultCustomization,
  type Customization,
  type PaintFinish,
  type TireType,
} from "@/lib/customization";
import type { GameSettings, GraphicsQuality } from "@/lib/settings";
import { formatNumber, type Lang, type TKey } from "@/lib/i18n";
import { VEHICLES, VEHICLE_CLASS_LABEL, getVehicle } from "@/lib/vehicles";

type T = (k: TKey) => string;

export interface LobbyRoom {
  code: string;
  mode: "follow" | "hns";
  phase: string;
  hostId: string;
  round?: number;
  result?: string | null;
  players: { id: string; name: string; vehicleId: string; color: string; role: string; found?: boolean }[];
}

/* ------------------------------------------------------------ primitives */

function Bar({ label, value, tint }: { label: string; value: number; tint?: string }) {
  const pct = Math.max(2, Math.min(100, value * 100));
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-[11px] text-slate-300">
        <span>{label}</span>
        <span className="tabular-nums text-slate-400">{Math.round(pct)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${pct}%`, background: tint ?? "linear-gradient(90deg,#22d3ee,#3b82f6)" }}
        />
      </div>
    </div>
  );
}

function Btn({
  children,
  onClick,
  variant = "ghost",
  className = "",
  disabled,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost" | "danger" | "amber";
  className?: string;
  disabled?: boolean;
}) {
  const styles: Record<string, string> = {
    primary:
      "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-[0_0_24px_-6px_rgba(34,211,238,0.8)] hover:from-cyan-400 hover:to-blue-500",
    amber:
      "bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-bold hover:from-amber-300 hover:to-orange-400",
    ghost: "bg-white/5 text-slate-100 ring-1 ring-white/15 hover:bg-white/10",
    danger: "bg-red-500/15 text-red-200 ring-1 ring-red-400/40 hover:bg-red-500/25",
  };
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`rounded-xl px-4 py-2.5 text-sm font-semibold uppercase tracking-wide transition disabled:cursor-not-allowed disabled:opacity-40 ${styles[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

function Seg<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            value === o.value
              ? "bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-300/60"
              : "bg-white/5 text-slate-300 ring-1 ring-white/10 hover:bg-white/10"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</div>
      {children}
    </div>
  );
}

function Slider({
  value,
  min,
  max,
  step,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-2 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-cyan-400"
    />
  );
}

function Swatches({
  colors,
  value,
  onChange,
}: {
  colors: string[];
  value: string;
  onChange: (c: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          style={{ background: c }}
          className={`h-8 w-8 rounded-full ring-2 transition ${
            value.toLowerCase() === c.toLowerCase()
              ? "ring-cyan-300 scale-110"
              : "ring-white/20 hover:ring-white/50"
          }`}
        />
      ))}
      <label className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-[10px] text-slate-300 ring-1 ring-white/20">
        +
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-0 w-0 opacity-0"
        />
      </label>
    </div>
  );
}

function Sheet({
  title,
  onBack,
  children,
  wide,
}: {
  title: string;
  onBack: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      dir="ltr"
      className={`pointer-events-auto absolute inset-x-0 bottom-0 flex max-h-[60%] flex-col rounded-t-3xl border border-white/10 bg-slate-950/80 p-4 shadow-2xl backdrop-blur-xl md:inset-y-0 md:left-auto md:right-0 md:h-full md:max-h-none md:w-[430px] md:rounded-none md:rounded-l-3xl ${
        wide ? "md:w-[520px]" : ""
      }`}
    >
      <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
        <h2 className="text-lg font-bold uppercase tracking-[0.18em] text-cyan-200">{title}</h2>
        <Btn onClick={onBack}>×</Btn>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">{children}</div>
    </div>
  );
}

/* -------------------------------------------------------------- main menu */

export function MainMenu({
  t,
  lang,
  name,
  onName,
  onLang,
  vehicleId,
  onPlay,
  onGarage,
  onCustomize,
  onMultiplayer,
  onSettings,
  onMissions,
  secrets,
}: {
  t: T;
  lang: Lang;
  name: string;
  onName: (v: string) => void;
  onLang: (l: Lang) => void;
  vehicleId: string;
  onPlay: () => void;
  onGarage: () => void;
  onCustomize: () => void;
  onMultiplayer: () => void;
  onSettings: () => void;
  onMissions: () => void;
  secrets: number;
}) {
  const spec = getVehicle(vehicleId);
  const items: { key: string; title: string; desc: string; action: () => void; accent?: boolean }[] = [
    { key: "play", title: t("play"), desc: t("playDesc"), action: onPlay, accent: true },
    { key: "multiplayer", title: t("multiplayer"), desc: t("multiplayerDesc"), action: onMultiplayer },
    { key: "garage", title: t("garage"), desc: t("garageDesc"), action: onGarage },
    { key: "customize", title: t("customize"), desc: t("customizeDesc"), action: onCustomize },
    { key: "missions", title: lang === "fa" ? "مأموریت‌ها و سکه‌ها" : "Missions & Coins", desc: lang === "fa" ? "مأموریت انجام بده و سکه جایزه بگیر" : "Complete missions and earn coins", action: onMissions },
    { key: "settings", title: t("settings"), desc: "", action: onSettings },
  ];
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4 md:p-8" dir={lang === "fa" ? "rtl" : "ltr"}>
      <div className="pointer-events-auto flex items-start justify-between gap-3">
        <div className="max-w-md rounded-2xl border border-white/10 bg-slate-950/55 px-5 py-4 backdrop-blur-md">
          <h1 className="bg-gradient-to-r from-cyan-300 via-white to-amber-300 bg-clip-text text-3xl font-black tracking-tight text-transparent md:text-5xl">
            {t("title")}
          </h1>
          <p className="mt-1 text-xs uppercase tracking-[0.3em] text-cyan-200/80">{t("subtitle")}</p>
          <p className="mt-2 max-w-sm text-xs leading-relaxed text-slate-300">{t("tagline")}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <Seg
            options={[
              { value: "fa", label: "فارسی" },
              { value: "en", label: "English" },
            ]}
            value={lang}
            onChange={(v) => onLang(v as Lang)}
          />
          <input
            value={name}
            onChange={(e) => onName(e.target.value)}
            placeholder={t("driverName")}
            className="w-40 rounded-lg bg-white/10 px-3 py-1.5 text-right text-xs text-white outline-none ring-1 ring-white/15 focus:ring-cyan-300/60"
          />
        </div>
      </div>

      <div className="pointer-events-auto flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex w-full max-w-sm flex-col gap-2">
          {items.map((it) => (
            <button
              key={it.key}
              type="button"
              onClick={it.action}
              className={`group rounded-2xl border px-4 py-3 text-start backdrop-blur-md transition ${
                it.accent
                  ? "border-cyan-300/50 bg-gradient-to-r from-cyan-500/25 to-blue-600/20 hover:from-cyan-400/35"
                  : "border-white/10 bg-slate-950/50 hover:border-cyan-300/40 hover:bg-slate-900/70"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-bold text-white">{it.title}</span>
                <span className="text-cyan-300 opacity-0 transition group-hover:opacity-100">→</span>
              </div>
              {it.desc ? <div className="mt-0.5 text-[11px] text-slate-300">{it.desc}</div> : null}
            </button>
          ))}
        </div>
        <div className="rounded-2xl border border-white/10 bg-slate-950/55 px-4 py-3 text-xs text-slate-300 backdrop-blur-md">
          <div className="text-[10px] uppercase tracking-[0.25em] text-slate-400">{t("vehicle")}</div>
          <div className="mt-1 text-lg font-bold text-white">{lang === "fa" ? spec.nameFa : spec.name}</div>
          <div className="text-[11px] text-cyan-200/80">{spec.brand}</div>
          <div className="mt-2 flex gap-4 text-[11px]">
            <span>{formatNumber(spec.topSpeed, lang)} {t("kmh")}</span>
            <span>{formatNumber(spec.power, lang)} hp</span>
          </div>
          {secrets > 0 && (
            <div className="mt-2 text-[11px] text-amber-300">
              {t("explored")}: {formatNumber(secrets, lang)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- garage */

export function GarageScreen({
  t,
  lang,
  vehicleId,
  onSelect,
  onBack,
}: {
  t: T;
  lang: Lang;
  vehicleId: string;
  onSelect: (id: string) => void;
  onBack: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "iran" | "intl">("all");
  const spec = getVehicle(vehicleId);
  const list = VEHICLES.filter((v) => (filter === "all" ? true : v.country === filter));
  return (
    <>
      <Sheet title={t("garage")} onBack={onBack} wide>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Seg
            options={[
              { value: "all", label: t("select") },
              { value: "iran", label: t("fromIran") },
              { value: "intl", label: t("fromWorld") },
            ]}
            value={filter}
            onChange={setFilter}
          />
          <span className="text-[11px] text-cyan-300">{t("allUnlocked")}</span>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <div className="text-base font-bold text-white">{lang === "fa" ? spec.nameFa : spec.name}</div>
              <div className="text-[11px] text-slate-400">
                {spec.brand} · {VEHICLE_CLASS_LABEL[spec.klass][lang]}
              </div>
            </div>
            <div className="text-right text-[11px] text-slate-300">
              <div>{formatNumber(spec.topSpeed, lang)} {t("kmh")}</div>
              <div>{formatNumber(spec.power, lang)} hp · {formatNumber(spec.mass, lang)} kg</div>
            </div>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            {lang === "fa" ? spec.taglineFa : spec.tagline}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
            <Bar label={t("speed")} value={spec.topSpeed / 330} />
            <Bar label={t("accel")} value={spec.accel / 12.5} tint="linear-gradient(90deg,#f59e0b,#ef4444)" />
            <Bar label={t("grip")} value={spec.grip / 1.95} tint="linear-gradient(90deg,#34d399,#059669)" />
            <Bar label={t("drift")} value={spec.drift / 0.8} tint="linear-gradient(90deg,#a78bfa,#7c3aed)" />
            <Bar label={t("offroad")} value={spec.offroad} tint="linear-gradient(90deg,#fbbf24,#b45309)" />
            <Bar label={t("brake")} value={spec.brake / 13.2} tint="linear-gradient(90deg,#60a5fa,#1d4ed8)" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2">
          {list.map((v) => {
            const active = v.id === vehicleId;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => onSelect(v.id)}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-start transition ${
                  active
                    ? "border-cyan-300/60 bg-cyan-500/15"
                    : "border-white/10 bg-white/5 hover:border-cyan-300/30 hover:bg-white/10"
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-white">
                    {lang === "fa" ? v.nameFa : v.name}
                  </span>
                  <span className="block truncate text-[11px] text-slate-400">
                    {v.brand} · {VEHICLE_CLASS_LABEL[v.klass][lang]} · {formatNumber(v.topSpeed, lang)} {t("kmh")}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span
                    className="h-4 w-4 rounded-full ring-1 ring-white/30"
                    style={{ background: v.color }}
                  />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                    {v.country === "iran" ? t("fromIran") : t("fromWorld")}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </Sheet>
    </>
  );
}

/* ------------------------------------------------------------ customizing */

export function CustomizeScreen({
  t,
  lang,
  vehicleId,
  customization,
  onChange,
  onBack,
}: {
  t: T;
  lang: Lang;
  vehicleId: string;
  customization: Customization;
  onChange: (c: Customization) => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<"exterior" | "performance" | "interior">("exterior");
  const spec = getVehicle(vehicleId);
  const c = customization;
  const stock = applyCustomization(spec, defaultCustomization(spec));
  const eff = applyCustomization(spec, c);
  const patch = (p: Partial<Customization>) => onChange({ ...c, ...p });

  const levelRow = (label: string, key: keyof Customization) => {
    const value = c[key] as number;
    return (
      <Row label={label}>
        <div className="flex items-center gap-2">
          {[0, 1, 2, 3].map((lv) => (
            <button
              key={lv}
              type="button"
              onClick={() => patch({ [key]: lv } as Partial<Customization>)}
              className={`h-9 flex-1 rounded-lg text-xs font-bold transition ${
                value >= lv && lv > 0
                  ? "bg-gradient-to-r from-cyan-500/70 to-blue-600/70 text-white"
                  : value === lv
                    ? "bg-white/20 text-white ring-1 ring-cyan-300/60"
                    : "bg-white/5 text-slate-400 ring-1 ring-white/10 hover:bg-white/10"
              }`}
            >
              {lv === 0 ? "0" : formatNumber(lv, lang)}
            </button>
          ))}
        </div>
      </Row>
    );
  };

  return (
    <Sheet title={t("customize")} onBack={onBack} wide>
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-bold text-white">
          {lang === "fa" ? spec.nameFa : spec.name}
        </div>
        <span className="text-[11px] text-cyan-300">{t("allUnlocked")}</span>
      </div>
      <Seg
        options={[
          { value: "exterior", label: t("exterior") },
          { value: "performance", label: t("performance") },
          { value: "interior", label: t("interior") },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "exterior" && (
        <div className="space-y-4">
          <Row label={t("paint")}>
            <Swatches colors={PAINT_SWATCHES} value={c.paint} onChange={(paint) => patch({ paint })} />
          </Row>
          <Row label={t("finish")}>
            <Seg
              options={(Object.keys(FINISH_LABELS) as PaintFinish[]).map((f) => ({
                value: f,
                label: FINISH_LABELS[f][lang],
              }))}
              value={c.paintFinish}
              onChange={(paintFinish) => patch({ paintFinish })}
            />
          </Row>
          <Row label={t("rimColor")}>
            <Swatches colors={RIM_SWATCHES} value={c.rimColor} onChange={(rimColor) => patch({ rimColor })} />
          </Row>
          <Row label={t("rimSize")}>
            <Slider value={c.rimSize} min={0} max={2} step={1} onChange={(rimSize) => patch({ rimSize })} />
          </Row>
          <Row label={t("tires")}>
            <Seg
              options={(Object.keys(TIRE_LABELS) as TireType[]).map((v) => ({
                value: v,
                label: TIRE_LABELS[v][lang],
              }))}
              value={c.tireType}
              onChange={(tireType) => patch({ tireType })}
            />
          </Row>
          <Row label={`${t("rideHeight")} (${c.rideHeight.toFixed(1)})`}>
            <Slider value={c.rideHeight} min={-1} max={1} step={0.1} onChange={(rideHeight) => patch({ rideHeight })} />
          </Row>
          <div className="grid grid-cols-2 gap-3">
            <Row label={t("frontBumper")}>
              <Slider value={c.frontBumper} min={0} max={2} step={1} onChange={(frontBumper) => patch({ frontBumper })} />
            </Row>
            <Row label={t("rearBumper")}>
              <Slider value={c.rearBumper} min={0} max={2} step={1} onChange={(rearBumper) => patch({ rearBumper })} />
            </Row>
            <Row label={t("spoiler")}>
              <Slider value={c.spoiler} min={0} max={2} step={1} onChange={(spoiler) => patch({ spoiler })} />
            </Row>
            <Row label={t("exhaust")}>
              <Slider value={c.exhaust} min={0} max={2} step={1} onChange={(exhaust) => patch({ exhaust })} />
            </Row>
          </div>
          <Row label={t("headlights")}>
            <Swatches
              colors={["#ffffff", "#fff3c4", "#bfe4ff", "#ffe0f0", "#c9ffd9"]}
              value={c.headlightTint}
              onChange={(headlightTint) => patch({ headlightTint })}
            />
          </Row>
          <Row label={t("taillights")}>
            <Swatches
              colors={["#ff2b2b", "#ff6b00", "#ff2bd0", "#ffffff", "#ffd400"]}
              value={c.taillightTint}
              onChange={(taillightTint) => patch({ taillightTint })}
            />
          </Row>
          <Row label={t("windowTint")}>
            <Slider value={c.windowTint} min={0} max={1} step={0.05} onChange={(windowTint) => patch({ windowTint })} />
          </Row>
          <Row label={t("plate")}>
            <input
              value={c.plate}
              maxLength={10}
              onChange={(e) => patch({ plate: e.target.value.toUpperCase() })}
              className="w-full rounded-lg bg-white/10 px-3 py-2 text-center text-sm font-bold tracking-[0.2em] text-white outline-none ring-1 ring-white/15 focus:ring-cyan-300/60"
            />
          </Row>
        </div>
      )}

      {tab === "performance" && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-white/5 p-3 text-center text-xs">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t("speed")}</div>
              <div className="text-base font-bold text-cyan-300">
                {formatNumber(eff.topSpeedMs * 3.6, lang)}
              </div>
              <div className="text-[10px] text-slate-500">
                {formatNumber(stock.topSpeedMs * 3.6, lang)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t("accel")}</div>
              <div className="text-base font-bold text-amber-300">{eff.engineAccel.toFixed(1)}</div>
              <div className="text-[10px] text-slate-500">{stock.engineAccel.toFixed(1)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t("grip")}</div>
              <div className="text-base font-bold text-emerald-300">{eff.grip.toFixed(2)}</div>
              <div className="text-[10px] text-slate-500">{stock.grip.toFixed(2)}</div>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-400">
            {lang === "fa"
              ? "همه ارتقاءها رایگان و بدون خرید درون‌برنامه‌ای هستند و روی فیزیک خودرو اثر واقعی دارند."
              : "Every upgrade is free, with no in-app purchases, and changes the real physics of the car."}
          </p>
          {levelRow(`${t("engineUp")} · ${formatNumber(eff.power, lang)} hp`, "engine")}
          {levelRow(t("accelUp"), "accel")}
          {levelRow(t("brakesUp"), "brakes")}
          {levelRow(t("suspensionUp"), "suspension")}
          {levelRow(t("handlingUp"), "handling")}
          {levelRow(`${t("transmissionUp")} · ${formatNumber(eff.gears, lang)} ${t("gears")}`, "transmission")}
          {levelRow(t("topSpeedUp"), "topSpeed")}
          <Btn variant="ghost" onClick={() => onChange(defaultCustomization(spec))}>
            {t("resetMods")}
          </Btn>
        </div>
      )}

      {tab === "interior" && (
        <div className="space-y-4">
          <Row label={t("interiorColor")}>
            <Swatches
              colors={INTERIOR_SWATCHES}
              value={c.interiorColor}
              onChange={(interiorColor) => patch({ interiorColor })}
            />
          </Row>
          <Row label={t("dashColor")}>
            <Swatches colors={INTERIOR_SWATCHES} value={c.dashColor} onChange={(dashColor) => patch({ dashColor })} />
          </Row>
          <Row label={t("cabinTrim")}>
            <Swatches colors={["#3a3f48", "#8b5e34", "#1f2937", "#b91c1c", "#d4d4d8"]} value={c.cabinTrim} onChange={(cabinTrim) => patch({ cabinTrim })} />
          </Row>
          <Row label={t("steeringWheel")}>
            <Seg
              options={[
                { value: "0", label: "—" },
                { value: "1", label: t("level") + " 1" },
                { value: "2", label: t("level") + " 2" },
              ]}
              value={String(c.steeringWheel)}
              onChange={(v) => patch({ steeringWheel: Number(v) })}
            />
          </Row>
          <p className="text-[11px] leading-relaxed text-slate-400">
            {lang === "fa"
              ? "برای دیدن داخل کابین، دوربین را روی حالت «داخل کابین» بگذارید."
              : "Switch the camera to Cockpit to sit inside the cabin."}
          </p>
        </div>
      )}
    </Sheet>
  );
}

/* -------------------------------------------------------------- settings */

export function SettingsScreen({
  t,
  lang,
  settings,
  onChange,
  onBack,
}: {
  t: T;
  lang: Lang;
  settings: GameSettings;
  onChange: (s: GameSettings) => void;
  onBack: () => void;
}) {
  const patch = (p: Partial<GameSettings>) => onChange({ ...settings, ...p });
  return (
    <Sheet title={t("settings")} onBack={onBack}>
      <Row label={t("graphics")}>
        <Seg
          options={[
            { value: "low", label: t("low") },
            { value: "medium", label: t("medium") },
            { value: "high", label: t("high") },
          ]}
          value={settings.graphics}
          onChange={(v) => patch({ graphics: v as GraphicsQuality })}
        />
      </Row>
      <Row label={t("camera")}>
        <Seg
          options={[
            { value: "chase", label: t("cameraChase") },
            { value: "near", label: t("cameraNear") },
            { value: "hood", label: t("cameraHood") },
            { value: "cockpit", label: t("cameraCockpit") },
          ]}
          value={settings.camera}
          onChange={(v) => patch({ camera: v as GameSettings["camera"] })}
        />
      </Row>
      <Row label={`${t("cameraDistance")} (${settings.cameraDistance.toFixed(1)} m)`}>
        <Slider value={settings.cameraDistance} min={3} max={9} step={0.1} onChange={(cameraDistance) => patch({ cameraDistance })} />
      </Row>
      <Row label={`${t("cameraHeight")} (${settings.cameraHeight.toFixed(1)} m)`}>
        <Slider value={settings.cameraHeight} min={0.8} max={3.2} step={0.1} onChange={(cameraHeight) => patch({ cameraHeight })} />
      </Row>
      <Row label={`${t("fov")} (${formatNumber(settings.fov, lang)}°)`}>
        <Slider value={settings.fov} min={55} max={95} step={1} onChange={(fov) => patch({ fov })} />
      </Row>
      <Row label={t("cameraShake")}>
        <Seg
          options={[
            { value: "on", label: t("on") },
            { value: "off", label: t("off") },
          ]}
          value={settings.cameraShake ? "on" : "off"}
          onChange={(v) => patch({ cameraShake: v === "on" })}
        />
      </Row>
      <Row label={t("steering")}>
        <Seg
          options={[
            { value: "buttons", label: t("steerButtons") },
            { value: "tilt", label: t("steerTilt") },
          ]}
          value={settings.steeringMode}
          onChange={(v) => patch({ steeringMode: v as GameSettings["steeringMode"] })}
        />
      </Row>
      <Row label={`${t("sensitivity")} (${settings.steeringSensitivity.toFixed(2)})`}>
        <Slider value={settings.steeringSensitivity} min={0.5} max={2} step={0.05} onChange={(steeringSensitivity) => patch({ steeringSensitivity })} />
      </Row>
      <Row label={t("gearbox")}>
        <Seg
          options={[
            { value: "auto", label: t("auto") },
            { value: "manual", label: t("manual") },
          ]}
          value={settings.transmission}
          onChange={(v) => patch({ transmission: v as GameSettings["transmission"] })}
        />
      </Row>
      <Row label={`${t("masterVolume")} (${Math.round(settings.masterVolume * 100)}%)`}>
        <Slider value={settings.masterVolume} min={0} max={1} step={0.05} onChange={(masterVolume) => patch({ masterVolume })} />
      </Row>
      <Row label={`${t("engineVolume")} (${Math.round(settings.engineVolume * 100)}%)`}>
        <Slider value={settings.engineVolume} min={0} max={1} step={0.05} onChange={(engineVolume) => patch({ engineVolume })} />
      </Row>
      <Row label={`${t("sfxVolume")} (${Math.round(settings.sfxVolume * 100)}%)`}>
        <Slider value={settings.sfxVolume} min={0} max={1} step={0.05} onChange={(sfxVolume) => patch({ sfxVolume })} />
      </Row>
      <Row label={t("minimapRotate")}>
        <Seg
          options={[
            { value: "on", label: t("on") },
            { value: "off", label: t("off") },
          ]}
          value={settings.minimapRotate ? "on" : "off"}
          onChange={(v) => patch({ minimapRotate: v === "on" })}
        />
      </Row>
      <Row label={`${t("minimapZoom")} (${settings.minimapZoom.toFixed(1)}×)`}>
        <Slider value={settings.minimapZoom} min={0.7} max={1.5} step={0.05} onChange={(minimapZoom) => patch({ minimapZoom })} />
      </Row>
      <Row label={t("timeOfDay")}>
        <Seg
          options={[
            { value: "dynamic", label: t("todDynamic") },
            { value: "day", label: t("todDay") },
            { value: "sunset", label: t("todSunset") },
            { value: "night", label: t("todNight") },
          ]}
          value={settings.timeOfDay}
          onChange={(v) => patch({ timeOfDay: v as GameSettings["timeOfDay"] })}
        />
      </Row>
      <Row label={t("weather")}>
        <Seg
          options={[
            { value: "clear", label: t("weatherClear") },
            { value: "rain", label: t("weatherRain") },
          ]}
          value={settings.weather}
          onChange={(v) => patch({ weather: v as GameSettings["weather"] })}
        />
      </Row>
      <Row label={t("hints")}>
        <Seg
          options={[
            { value: "on", label: t("on") },
            { value: "off", label: t("off") },
          ]}
          value={settings.showHints ? "on" : "off"}
          onChange={(v) => patch({ showHints: v === "on" })}
        />
      </Row>
    </Sheet>
  );
}

/* ----------------------------------------------------------- multiplayer */


/* ---------------------------------------------------------- missions */

export interface MissionCard {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  reward: number;
  claimed: boolean;
}

export function MissionsScreen({
  lang,
  coins,
  infiniteMoney,
  missions,
  onClaim,
  onRedeem,
  onBack,
}: {
  lang: Lang;
  coins: number;
  infiniteMoney: boolean;
  missions: MissionCard[];
  onClaim: (id: string) => void;
  onRedeem: (code: string) => boolean;
  onBack: () => void;
}) {
  const [secretCode, setSecretCode] = useState("");
  const [codeMessage, setCodeMessage] = useState("");
  const fa = lang === "fa";
  return (
    <Sheet title={fa ? "مأموریت‌ها و سکه‌ها" : "Missions & Coins"} onBack={onBack} wide>
      <div className="rounded-2xl border border-amber-300/25 bg-amber-400/10 p-4">
        <div className="text-xs text-amber-200">{fa ? "موجودی سکه" : "Coin balance"}</div>
        <div className="mt-1 text-3xl font-black text-white">{infiniteMoney ? "∞" : formatNumber(coins, lang)} <span className="text-sm font-bold text-amber-200">{fa ? "سکه" : "COINS"}</span></div>
        {infiniteMoney && <div className="mt-1 text-xs text-emerald-300">{fa ? "پول بی‌نهایت فعال است؛ خریدها موجودی را کم نمی‌کنند." : "Infinite money is active; purchases do not reduce the balance."}</div>}
      </div>

      <Row label={fa ? "کد ویژه" : "Redeem code"}>
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              value={secretCode}
              onChange={(e) => setSecretCode(e.target.value)}
              placeholder="Enter code"
              autoCapitalize="none"
              className="min-w-0 flex-1 rounded-lg bg-white/10 px-3 py-2 text-center font-mono text-sm text-white outline-none ring-1 ring-white/15 focus:ring-cyan-300/60"
            />
            <Btn variant="amber" onClick={() => {
              const ok = onRedeem(secretCode);
              setCodeMessage(ok ? (fa ? "پول بی‌نهایت فعال شد." : "Infinite money activated.") : (fa ? "کد اشتباه است." : "Invalid code."));
            }}>
              {fa ? "فعال‌سازی" : "Activate"}
            </Btn>
          </div>
          {codeMessage && <div className={`text-xs ${infiniteMoney ? "text-emerald-300" : "text-amber-200"}`}>{codeMessage}</div>}
        </div>
      </Row>

      <Row label={fa ? "مأموریت‌ها" : "Missions"}>
        <div className="space-y-3">
          {missions.map((mission) => {
            const value = Math.min(mission.progress, mission.target);
            const complete = value >= mission.target;
            const percent = Math.max(0, Math.min(100, (value / mission.target) * 100));
            return (
              <div key={mission.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white">{mission.title}</div>
                    <div className="mt-1 text-[11px] text-slate-400">{mission.description}</div>
                  </div>
                  <div className="shrink-0 text-xs font-bold text-amber-200">+{formatNumber(mission.reward, lang)} ◈</div>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
                  <div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${percent}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-400">{formatNumber(value, lang)} / {formatNumber(mission.target, lang)}</span>
                  {mission.claimed ? (
                    <span className="text-emerald-300">{fa ? "دریافت شد" : "Claimed"}</span>
                  ) : (
                    <Btn variant={complete ? "primary" : "ghost"} disabled={!complete} onClick={() => onClaim(mission.id)}>
                      {fa ? "دریافت جایزه" : "Claim reward"}
                    </Btn>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Row>
    </Sheet>
  );
}

export function MultiplayerScreen({
  t,
  lang,
  room,
  playerId,
  busy,
  error,
  hotspotOffer,
  hotspotAnswer,
  onCreate,
  onJoin,
  onAcceptAnswer,
  onCreateInvite,
  onStart,
  onLeave,
  onBack,
}: {
  t: T;
  lang: Lang;
  room: LobbyRoom | null;
  playerId: string;
  busy: boolean;
  error: string | null;
  hotspotOffer: string;
  hotspotAnswer: string;
  onCreate: (name: string, mode: "follow" | "hns") => void;
  onJoin: (offer: string) => void;
  onAcceptAnswer: (answer: string) => void;
  onCreateInvite: () => void;
  onStart: () => void;
  onLeave: () => void;
  onBack: () => void;
}) {
  const [roomName, setRoomName] = useState("ایران درایو");
  const [mode, setMode] = useState<"follow" | "hns">("follow");
  const [offerInput, setOfferInput] = useState("");
  const [answerInput, setAnswerInput] = useState("");
  const fa = lang === "fa";

  const shareText = async (value: string) => {
    try {
      if (navigator.share) {
        await navigator.share({ text: value });
        return;
      }
      await navigator.clipboard.writeText(value);
    } catch {
      try { await navigator.clipboard.writeText(value); } catch { /* visible text remains selectable */ }
    }
  };

  if (room) {
    const isHost = room.hostId === playerId;
    const hns = room.mode === "hns";
    return (
      <Sheet title={t("lobby")} onBack={onLeave}>
        <div className="rounded-2xl border border-cyan-300/30 bg-cyan-500/10 p-3">
          <div className="text-[10px] uppercase tracking-[0.25em] text-cyan-200">{fa ? "اتاق هات‌اسپات" : "Hotspot room"}</div>
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className="font-mono text-3xl font-black tracking-[0.3em] text-white">{room.code}</span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] text-emerald-200">{fa ? "شبکهٔ محلی" : "Local network"}</span>
          </div>
          <div className="mt-2 text-xs text-slate-200">{hns ? t("modeHnS") : t("modeFollow")}</div>
          <div className="mt-2 text-[11px] leading-relaxed text-slate-300">
            {fa
              ? "همهٔ گوشی‌ها باید به هات‌اسپات یک گوشی یا یک وای‌فای مشترک وصل باشند. پس از ردوبدل کردن دعوت‌نامه و پاسخ، اطلاعات بازی مستقیم در شبکهٔ محلی منتقل می‌شود."
              : "All phones must join the same hotspot or Wi-Fi. After exchanging the invite and answer, game data travels directly over the local network."}
          </div>
        </div>

        {isHost ? (
          <>
            <Row label={fa ? "دعوت‌نامهٔ این بازیکن" : "Invite for the next player"}>
              <div className="space-y-2">
                <textarea readOnly value={hotspotOffer} rows={4} className="w-full break-all rounded-lg bg-black/30 px-3 py-2 font-mono text-[10px] leading-relaxed text-slate-200 outline-none ring-1 ring-white/15" />
                <div className="grid grid-cols-2 gap-2">
                  <Btn className="w-full" onClick={() => void shareText(hotspotOffer)}>{fa ? "ارسال / کپی" : "Share / Copy"}</Btn>
                  <Btn className="w-full" onClick={onCreateInvite} disabled={busy}>{fa ? "دعوت‌نامهٔ جدید" : "New invite"}</Btn>
                </div>
                <div className="text-[10px] leading-relaxed text-slate-400">
                  {fa ? "برای هر گوشی جدید، دعوت‌نامهٔ تازه بساز؛ هر دعوت‌نامه فقط برای یک اتصال است." : "Create a fresh invite for each new phone. Each invite is for one connection."}
                </div>
              </div>
            </Row>
            <Row label={fa ? "پاسخ گوشی مهمان" : "Guest answer"}>
              <div className="space-y-2">
                <textarea value={answerInput} onChange={(e) => setAnswerInput(e.target.value)} rows={4} placeholder={fa ? "پاسخی که مهمان فرستاده اینجا قرار بده…" : "Paste the answer received from the guest…"} className="w-full break-all rounded-lg bg-white/10 px-3 py-2 font-mono text-[10px] leading-relaxed text-white outline-none ring-1 ring-white/15 focus:ring-cyan-300/60" />
                <Btn variant="primary" className="w-full" onClick={() => answerInput.trim() && onAcceptAnswer(answerInput.trim())} disabled={busy || !answerInput.trim()}>
                  {fa ? "تأیید و اتصال بازیکن" : "Accept and connect player"}
                </Btn>
              </div>
            </Row>
          </>
        ) : (
          <Row label={fa ? "پاسخ اتصال؛ برای میزبان بفرست" : "Connection answer; send it to the host"}>
            <div className="space-y-2">
              <textarea readOnly value={hotspotAnswer} rows={4} className="w-full break-all rounded-lg bg-black/30 px-3 py-2 font-mono text-[10px] leading-relaxed text-slate-200 outline-none ring-1 ring-white/15" />
              <Btn className="w-full" onClick={() => void shareText(hotspotAnswer)}>{fa ? "ارسال پاسخ به میزبان / کپی" : "Share answer with host / Copy"}</Btn>
              <div className="text-[11px] leading-relaxed text-amber-100">
                {fa ? "تا وقتی میزبان پاسخ را وارد و تأیید نکند، اتصال کامل نمی‌شود." : "The connection is not complete until the host enters and accepts this answer."}
              </div>
            </div>
          </Row>
        )}

        <Row label={`${t("players")} (${room.players.length}/8)`}>
          <div className="space-y-1.5">
            {room.players.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-xs">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ background: p.color }} />
                  <span className="font-semibold text-white">{p.name}</span>
                  {p.id === playerId && <span className="text-cyan-300">({t("you")})</span>}
                  {p.id === room.hostId && <span className="text-amber-300">★ {t("host")}</span>}
                </span>
                {hns && (
                  <span className={p.role === "seeker" ? "text-amber-300" : "text-emerald-300"}>
                    {p.role === "seeker" ? t("seeker") : t("hider")}
                  </span>
                )}
              </div>
            ))}
          </div>
        </Row>

        {error && <div className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-200">{error}</div>}
        {isHost ? (
          <Btn variant="primary" className="w-full" onClick={onStart} disabled={busy || room.players.length < 2 || (room.phase !== "lobby" && room.phase !== "ended")}>
            {t("startSession")}
          </Btn>
        ) : (
          <div className="rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-300">{t("waitingHost")}</div>
        )}
        <Btn variant="danger" className="w-full" onClick={onLeave}>{t("leave")}</Btn>
      </Sheet>
    );
  }

  return (
    <Sheet title={t("lobby")} onBack={onBack}>
      <div className="rounded-xl border border-emerald-300/20 bg-emerald-400/10 px-3 py-3 text-[11px] leading-relaxed text-emerald-100">
        {fa
          ? "چندنفرهٔ هات‌اسپات بدون سرور اینترنتی: یک گوشی هات‌اسپات را روشن کند؛ بقیه گوشی‌ها به همان هات‌اسپات وصل شوند. میزبان اتاق می‌سازد و دعوت‌نامه را به مهمان می‌فرستد؛ مهمان پاسخ می‌سازد و برای میزبان می‌فرستد."
          : "Offline hotspot multiplayer: one phone enables its hotspot and the others join it. The host creates a room and shares an invite; each guest creates an answer and sends it back to the host."}
      </div>
      <Row label={t("createRoom")}>
        <div className="space-y-2">
          <input value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder={t("roomName")} className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm text-white outline-none ring-1 ring-white/15 focus:ring-cyan-300/60" />
          <div className="grid gap-2 sm:grid-cols-2">
            {(["follow", "hns"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} className={`rounded-xl border px-3 py-3 text-start transition ${mode === m ? "border-cyan-300/60 bg-cyan-500/15" : "border-white/10 bg-white/5 hover:border-cyan-300/30"}`}>
                <div className="text-sm font-bold text-white">{m === "follow" ? t("modeFollow") : t("modeHnS")}</div>
                <div className="mt-1 text-[11px] leading-relaxed text-slate-400">{m === "follow" ? t("modeFollowDesc") : t("modeHnSDesc")}</div>
              </button>
            ))}
          </div>
          <Btn variant="primary" className="w-full" onClick={() => onCreate(roomName, mode)} disabled={busy}>{fa ? "ساخت اتاق هات‌اسپات" : "Create hotspot room"}</Btn>
        </div>
      </Row>

      <Row label={fa ? "ورود با دعوت‌نامهٔ میزبان" : "Join using host invite"}>
        <div className="space-y-2">
          <textarea value={offerInput} onChange={(e) => setOfferInput(e.target.value)} rows={5} placeholder={fa ? "متن کامل دعوت‌نامه را اینجا جای‌گذاری کن…" : "Paste the full invite text here…"} className="w-full break-all rounded-lg bg-white/10 px-3 py-2 font-mono text-[10px] leading-relaxed text-white outline-none ring-1 ring-white/15 focus:ring-cyan-300/60" />
          <Btn variant="amber" className="w-full" onClick={() => offerInput.trim() && onJoin(offerInput.trim())} disabled={busy || !offerInput.trim()}>{fa ? "ساخت پاسخ اتصال" : "Generate connection answer"}</Btn>
        </div>
      </Row>
      {error && <div className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-200">{error}</div>}
      <div className="rounded-lg bg-white/5 px-3 py-2 text-[10px] leading-relaxed text-slate-400">
        {fa ? "بازی را در هر گوشی یک‌بار از نشانی HTTPS باز کن. این نسخه گوشی‌ها را خودکار پیدا نمی‌کند؛ دعوت‌نامه و پاسخ باید یک‌بار بین دستگاه‌ها ردوبدل شوند. بعد از اتصال، دادهٔ بازی مستقیماً از هات‌اسپات عبور می‌کند و نیازی به اینترنت یا STUN/TURN نیست." : "Open the game once on each phone from its HTTPS address. This build does not discover phones automatically; exchange the invite and answer once. After pairing, gameplay data travels directly over the hotspot without internet or STUN/TURN."}
      </div>
    </Sheet>
  );
}

