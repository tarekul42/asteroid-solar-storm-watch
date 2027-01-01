DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payload TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE saved_asteroids (
  asteroid_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  saved_at INTEGER NOT NULL
);
