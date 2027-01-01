import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One row per successful refresh: the whole watch snapshot as JSON.
// Only the newest few are kept (pruned on save).
export const snapshots = sqliteTable("snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  payload: text("payload").notNull(),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
});

// Asteroids the user chose to keep an eye on. User-owned: refresh never
// touches this table.
export const savedAsteroids = sqliteTable("saved_asteroids", {
  asteroidId: text("asteroid_id").primaryKey(),
  name: text("name").notNull(),
  savedAt: integer("saved_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
