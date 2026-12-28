import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Player profile. Identity is a client generated device id (no login required).
 */
export const profiles = pgTable("profiles", {
  id: text("id").primaryKey(),
  name: text("name").notNull().default("Driver"),
  language: text("language").notNull().default("fa"),
  vehicleId: text("vehicle_id").notNull().default("peugeot_206"),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  stats: jsonb("stats").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Per-profile, per-vehicle customization (everything is free / unlocked).
 */
export const garageEntries = pgTable(
  "garage_entries",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id").notNull(),
    vehicleId: text("vehicle_id").notNull(),
    customization: jsonb("customization").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("garage_entries_profile_vehicle_idx").on(table.profileId, table.vehicleId),
  ],
);

/**
 * Durable lobby directory. Live simulation state lives in the realtime room store,
 * this table makes the lobby list survive page reloads and server restarts.
 */
export const rooms = pgTable(
  "rooms",
  {
    code: text("code").primaryKey(),
    mode: text("mode").notNull().default("follow"),
    name: text("name").notNull().default("Room"),
    hostId: text("host_id").notNull(),
    hostName: text("host_name").notNull(),
    playerCount: integer("player_count").notNull().default(1),
    maxPlayers: integer("max_players").notNull().default(8),
    status: text("status").notNull().default("lobby"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("rooms_last_seen_idx").on(table.lastSeenAt)],
);
