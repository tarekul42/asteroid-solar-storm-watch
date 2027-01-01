// Asteroid & Solar Storm Watch — server actions.
//
// Data comes from public NASA / NOAA JSON APIs, fetched server-side and
// cached as a snapshot row. A refresh merges fresh slices over the previous
// snapshot, so one failing source never blanks the page; the refresh
// helpers keep the last good snapshot when everything fails.

import {
  defineAction,
  refreshData,
  refreshStatus,
  refreshStatusSchema,
  z,
  type ActionsModule,
  type Ctx,
} from "@hatch/space-sdk";
import { desc, eq, lte } from "drizzle-orm";
import * as schema from "./schema";

const REFRESH_KEY = "watch";
const NASA_KEY = "DEMO_KEY";
const LUNAR_KM = 384_400;
const AU_KM = 149_597_870.7;

const asteroidSchema = z.object({
  id: z.string(),
  name: z.string(),
  approachAt: z.string(),
  lunar: z.number(),
  km: z.number(),
  velocityKms: z.number(),
  diameterMinM: z.number().nullable(),
  diameterMaxM: z.number().nullable(),
  sizeEstimated: z.boolean(),
  hazardous: z.boolean().nullable(),
  sentry: z.boolean(),
  absoluteMagnitude: z.number().nullable(),
  jplUrl: z.string().nullable(),
});

const snapshotSchema = z.object({
  fetchedAt: z.string(),
  asteroidsAsOf: z.string().nullable(),
  asteroidSource: z.enum(["neows", "cad", "merged"]).nullable(),
  asteroids: z.array(asteroidSchema),
  weatherAsOf: z.string().nullable(),
  kpLatest: z.number().nullable(),
  kpLatestAt: z.string().nullable(),
  kpSeries: z.array(z.object({ t: z.string(), kp: z.number() })),
  flareClass: z.string().nullable(),
  flareFlux: z.number().nullable(),
  flareAt: z.string().nullable(),
  alerts: z.array(
    z.object({
      id: z.string(),
      issuedAt: z.string(),
      headline: z.string(),
      impacts: z.string(),
    }),
  ),
  cmes: z.array(
    z.object({
      id: z.string(),
      startTime: z.string(),
      speedKms: z.number().nullable(),
      sourceLocation: z.string().nullable(),
      note: z.string(),
    }),
  ),
  storms: z.array(
    z.object({
      id: z.string(),
      startTime: z.string(),
      peakKp: z.number().nullable(),
      link: z.string().nullable(),
    }),
  ),
  sliceErrors: z.array(z.string()),
});

type Snapshot = z.infer<typeof snapshotSchema>;
type Asteroid = z.infer<typeof asteroidSchema>;

const emptySnapshot = (): Snapshot => ({
  fetchedAt: new Date(0).toISOString(),
  asteroidsAsOf: null,
  asteroidSource: null,
  asteroids: [],
  weatherAsOf: null,
  kpLatest: null,
  kpLatestAt: null,
  kpSeries: [],
  flareClass: null,
  flareFlux: null,
  flareAt: null,
  alerts: [],
  cmes: [],
  storms: [],
  sliceErrors: [],
});

export const Actions = {
  getWatch: defineAction({
    description:
      "Returns the latest cached asteroid and space-weather snapshot, the user's saved asteroid ids, and refresh status.",
    request: z.object({}),
    response: z.object({
      snapshot: snapshotSchema.nullable(),
      savedIds: z.array(z.string()),
      status: refreshStatusSchema,
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [latest] = await db
        .select()
        .from(schema.snapshots)
        .orderBy(desc(schema.snapshots.id))
        .limit(1);
      const saved = await db.select().from(schema.savedAsteroids);
      return {
        snapshot: latest ? parseSnapshot(latest.payload) : null,
        savedIds: saved.map((row) => row.asteroidId),
        status: await refreshStatus(ctx, REFRESH_KEY),
      };
    },
  }),

  refreshWatch: defineAction({
    description:
      "Fetches fresh asteroid close approaches and space weather from NASA and NOAA and saves them as the new snapshot; on failure the previous snapshot is kept.",
    request: z.object({}),
    response: z.object({
      status: refreshStatusSchema,
      fetchedAt: z.string().nullable(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [latest] = await db
        .select()
        .from(schema.snapshots)
        .orderBy(desc(schema.snapshots.id))
        .limit(1);
      const previous = latest ? parseSnapshot(latest.payload) : null;
      let savedAt: string | null = null;
      const status = await refreshData(ctx, REFRESH_KEY, {
        label: "space data",
        isEmpty: () => false,
        fetch: (signal) => fetchSnapshot(signal, previous),
        save: async (snapshot) => {
          savedAt = snapshot.fetchedAt;
          await db.insert(schema.snapshots).values({
            payload: JSON.stringify(snapshot),
            fetchedAt: new Date(snapshot.fetchedAt),
          });
          // Keep only the newest five snapshots.
          const rows = await db
            .select({ id: schema.snapshots.id })
            .from(schema.snapshots)
            .orderBy(desc(schema.snapshots.id))
            .limit(6);
          const cutoff = rows[5];
          if (cutoff) {
            await db.delete(schema.snapshots).where(lte(schema.snapshots.id, cutoff.id));
          }
        },
      });
      ctx.invalidateQueries();
      return { status, fetchedAt: savedAt };
    },
  }),

  toggleSaved: defineAction({
    description: "Saves or unsaves one asteroid on the user's watchlist and returns the saved ids.",
    request: z.object({
      asteroidId: z.string().trim().min(1).max(120),
      name: z.string().trim().min(1).max(200),
    }),
    response: z.object({ savedIds: z.array(z.string()) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [existing] = await db
        .select()
        .from(schema.savedAsteroids)
        .where(eq(schema.savedAsteroids.asteroidId, args.asteroidId))
        .limit(1);
      if (existing) {
        await db
          .delete(schema.savedAsteroids)
          .where(eq(schema.savedAsteroids.asteroidId, args.asteroidId));
      } else {
        await db.insert(schema.savedAsteroids).values({
          asteroidId: args.asteroidId,
          name: args.name,
        });
      }
      const saved = await db.select().from(schema.savedAsteroids);
      ctx.invalidateQueries();
      return { savedIds: saved.map((row) => row.asteroidId) };
    },
  }),
} satisfies ActionsModule;

function parseSnapshot(payload: string): Snapshot | null {
  try {
    const parsed = snapshotSchema.safeParse(JSON.parse(payload));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---------- fetching ----------

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  return (await res.json()) as unknown;
}

function utcDate(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function fetchSnapshot(signal: AbortSignal, previous: Snapshot | null): Promise<Snapshot> {
  const now = new Date().toISOString();
  const next: Snapshot = { ...(previous ?? emptySnapshot()), fetchedAt: now, sliceErrors: [] };
  let successes = 0;

  const [asteroids, kp, alerts, flare, cmes, storms] = await Promise.allSettled([
    fetchAsteroids(signal),
    fetchKp(signal),
    fetchAlerts(signal),
    fetchFlare(signal),
    fetchCmes(signal),
    fetchStorms(signal),
  ]);

  if (asteroids.status === "fulfilled") {
    next.asteroids = asteroids.value.asteroids;
    next.asteroidSource = asteroids.value.source;
    next.asteroidsAsOf = now;
    successes++;
  } else {
    next.sliceErrors.push("Asteroid feed unreachable — showing the last fetched approaches.");
  }

  let weatherOk = false;
  if (kp.status === "fulfilled") {
    next.kpLatest = kp.value.latest;
    next.kpLatestAt = kp.value.latestAt;
    next.kpSeries = kp.value.series;
    weatherOk = true;
  }
  if (alerts.status === "fulfilled") {
    next.alerts = alerts.value;
    weatherOk = true;
  }
  if (flare.status === "fulfilled") {
    next.flareClass = flare.value.classLabel;
    next.flareFlux = flare.value.flux;
    next.flareAt = flare.value.at;
    weatherOk = true;
  }
  if (cmes.status === "fulfilled") {
    next.cmes = cmes.value;
    weatherOk = true;
  }
  if (storms.status === "fulfilled") {
    next.storms = storms.value;
    weatherOk = true;
  }
  if (weatherOk) {
    next.weatherAsOf = now;
    successes++;
  } else {
    next.sliceErrors.push("Space-weather feeds unreachable — showing the last fetched readings.");
  }

  if (successes === 0) {
    throw new Error("NASA and NOAA feeds are unreachable right now.");
  }
  return next;
}

// ---------- asteroids: NeoWs primary, JPL CAD fallback ----------

async function fetchAsteroids(
  signal: AbortSignal,
): Promise<{ asteroids: Asteroid[]; source: "neows" | "cad" | "merged" }> {
  // NeoWs carries sizes and hazard flags but misses small, newly discovered
  // objects — often the closest passes. JPL CAD catches those. Merge both,
  // preferring NeoWs fields where an object appears in each.
  const [neows, cad, cadPha] = await Promise.allSettled([
    fetchNeoWs(signal),
    fetchCad(signal, false),
    fetchCad(signal, true),
  ]);
  if (neows.status === "rejected" && cad.status === "rejected") {
    throw new Error("Both asteroid feeds unreachable");
  }
  const hazardousDes = new Set(
    cadPha.status === "fulfilled" ? cadPha.value.map((a) => designationKey(a.name)) : [],
  );
  const byKey = new Map<string, Asteroid>();
  if (cad.status === "fulfilled") {
    for (const asteroid of cad.value) {
      byKey.set(designationKey(asteroid.name), {
        ...asteroid,
        hazardous: hazardousDes.has(designationKey(asteroid.name)) ? true : null,
      });
    }
  }
  if (neows.status === "fulfilled") {
    for (const asteroid of neows.value) {
      byKey.set(designationKey(asteroid.name), asteroid);
    }
  }
  const asteroids = [...byKey.values()]
    .sort((a, b) => a.lunar - b.lunar)
    .slice(0, 80);
  const source =
    neows.status === "fulfilled" && cad.status === "fulfilled"
      ? "merged"
      : neows.status === "fulfilled"
        ? "neows"
        : "cad";
  return { asteroids, source };
}

function designationKey(name: string): string {
  const match = /\(([^)]+)\)/.exec(name);
  return (match?.[1] ?? name).replace(/\s+/g, " ").trim().toUpperCase();
}

async function fetchNeoWs(signal: AbortSignal): Promise<Asteroid[]> {
  const url =
    `https://api.nasa.gov/neo/rest/v1/feed?start_date=${utcDate(0)}` +
    `&end_date=${utcDate(6)}&api_key=${NASA_KEY}`;
  const data = asRecord(await fetchJson(url, signal));
  const byDate = asRecord(data?.["near_earth_objects"]);
  if (!byDate) throw new Error("NeoWs returned no near_earth_objects");
  const out: Asteroid[] = [];
  for (const dayList of Object.values(byDate)) {
    for (const raw of asArray(dayList)) {
      const neo = asRecord(raw);
      if (!neo) continue;
      const approaches = asArray(neo["close_approach_data"])
        .map(asRecord)
        .filter((a): a is Record<string, unknown> => a !== null);
      const approach = approaches[0];
      if (!approach) continue;
      const miss = asRecord(approach["miss_distance"]);
      const velocity = asRecord(approach["relative_velocity"]);
      const diameter = asRecord(asRecord(neo["estimated_diameter"])?.["meters"]);
      const epoch = num(approach["epoch_date_close_approach"]);
      const lunar = num(miss?.["lunar"]);
      const km = num(miss?.["kilometers"]);
      if (epoch === null || lunar === null || km === null) continue;
      out.push({
        id: str(neo["id"]) ?? str(neo["name"]) ?? `neo-${out.length}`,
        name: cleanName(str(neo["name"]) ?? "Unnamed object"),
        approachAt: new Date(epoch).toISOString(),
        lunar,
        km,
        velocityKms: num(velocity?.["kilometers_per_second"]) ?? 0,
        diameterMinM: num(diameter?.["estimated_diameter_min"]),
        diameterMaxM: num(diameter?.["estimated_diameter_max"]),
        sizeEstimated: false,
        hazardous: typeof neo["is_potentially_hazardous_asteroid"] === "boolean"
          ? neo["is_potentially_hazardous_asteroid"]
          : null,
        sentry: neo["is_sentry_object"] === true,
        absoluteMagnitude: num(neo["absolute_magnitude_h"]),
        jplUrl: str(neo["nasa_jpl_url"]),
      });
    }
  }
  if (out.length === 0) throw new Error("NeoWs returned no approaches");
  return out.sort((a, b) => a.lunar - b.lunar);
}

async function fetchCad(signal: AbortSignal, phaOnly: boolean): Promise<Asteroid[]> {
  const url =
    `https://ssd-api.jpl.nasa.gov/cad.api?dist-max=0.1&date-min=${utcDate(0)}` +
    `&date-max=${utcDate(7)}&sort=dist${phaOnly ? "&pha=true" : ""}`;
  const data = asRecord(await fetchJson(url, signal));
  const fields = asArray(data?.["fields"]).map((f) => str(f) ?? "");
  const idx = (name: string) => fields.indexOf(name);
  const out: Asteroid[] = [];
  for (const row of asArray(data?.["data"])) {
    const cells = asArray(row);
    const des = str(cells[idx("des")]);
    const cd = str(cells[idx("cd")]); // "2027-Jan-02 05:10" UTC
    const distAu = num(cells[idx("dist")]);
    if (!des || !cd || distAu === null) continue;
    const when = parseCadDate(cd);
    if (!when) continue;
    const h = num(cells[idx("h")]);
    // Diameter from absolute magnitude, assuming albedo 0.14 (typical rocky body).
    const diameterM = h === null ? null : (1329 / Math.sqrt(0.14)) * 10 ** (-h / 5) * 1000;
    out.push({
      id: `cad-${des}`,
      name: des,
      approachAt: when.toISOString(),
      lunar: (distAu * AU_KM) / LUNAR_KM,
      km: distAu * AU_KM,
      velocityKms: num(cells[idx("v_rel")]) ?? 0,
      diameterMinM: diameterM,
      diameterMaxM: diameterM,
      sizeEstimated: true,
      hazardous: null,
      sentry: false,
      absoluteMagnitude: h,
      jplUrl: null,
    });
  }
  if (out.length === 0) throw new Error("CAD returned no approaches");
  return out.sort((a, b) => a.lunar - b.lunar);
}

function parseCadDate(cd: string): Date | null {
  const months: Record<string, number> = {
    Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
    Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
  };
  const m = /^(\d{4})-([A-Za-z]{3})-(\d{2}) (\d{2}):(\d{2})$/.exec(cd);
  if (!m) return null;
  const month = months[m[2] ?? ""];
  if (month === undefined) return null;
  return new Date(Date.UTC(Number(m[1]), month, Number(m[3]), Number(m[4]), Number(m[5])));
}

function cleanName(name: string): string {
  // NeoWs names look like "163454 (2002 RN129)" or "(2026 YM3)".
  return name.replace(/^\((.+)\)$/, "$1").trim();
}

// ---------- space weather ----------

async function fetchKp(signal: AbortSignal) {
  const data = asArray(
    await fetchJson("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json", signal),
  );
  const series = data
    .map(asRecord)
    .filter((r): r is Record<string, unknown> => r !== null)
    .map((r) => ({ t: `${str(r["time_tag"]) ?? ""}Z`, kp: num(r["Kp"]) ?? -1 }))
    .filter((p) => p.kp >= 0 && p.t.length > 1);
  if (series.length === 0) throw new Error("Kp feed empty");
  const trimmed = series.slice(-32); // ~4 days of 3-hourly readings
  const last = trimmed[trimmed.length - 1];
  return { latest: last?.kp ?? null, latestAt: last?.t ?? null, series: trimmed };
}

async function fetchAlerts(signal: AbortSignal): Promise<Snapshot["alerts"]> {
  const data = asArray(
    await fetchJson("https://services.swpc.noaa.gov/products/alerts.json", signal),
  );
  const byProduct = new Map<string, Snapshot["alerts"][number]>();
  for (const raw of data) {
    const alert = asRecord(raw);
    if (!alert) continue;
    const product = str(alert["product_id"]) ?? "";
    const issuedRaw = str(alert["issue_datetime"]) ?? "";
    const message = str(alert["message"]) ?? "";
    const issuedAt = issuedRaw ? `${issuedRaw.replace(" ", "T").slice(0, 19)}Z` : "";
    if (!product || !issuedAt) continue;
    const lines = message.split(/\r?\n/).map((l) => l.trim());
    const headline =
      lines.find((l) => /^(ALERT|WARNING|WATCH|SUMMARY|EXTENDED WARNING|CONTINUED ALERT):/.test(l)) ??
      lines.find((l) => l.length > 10) ??
      "Space weather message";
    const impactStart = lines.findIndex((l) => l.startsWith("Potential Impacts:"));
    const impacts =
      impactStart >= 0
        ? lines
            .slice(impactStart + 1)
            .filter((l) => l.length > 0 && !l.startsWith("NOAA Space Weather Scale"))
            .slice(0, 3)
            .join(" ")
        : "";
    const existing = byProduct.get(product);
    if (!existing || issuedAt > existing.issuedAt) {
      byProduct.set(product, {
        id: `${product}-${issuedAt}`,
        issuedAt,
        headline: headline.replace(/^(EXTENDED WARNING|CONTINUED ALERT):\s*/, "$1: "),
        impacts,
      });
    }
  }
  return [...byProduct.values()]
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    .slice(0, 5);
}

async function fetchFlare(signal: AbortSignal) {
  const data = asArray(
    await fetchJson("https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json", signal),
  );
  let best: { flux: number; at: string } | null = null;
  for (const raw of data) {
    const row = asRecord(raw);
    if (!row || row["energy"] !== "0.1-0.8nm") continue;
    const flux = num(row["flux"]);
    const at = str(row["time_tag"]);
    if (flux === null || !at) continue;
    if (!best || at > best.at) best = { flux, at };
  }
  if (!best) throw new Error("X-ray feed empty");
  return { classLabel: flareClass(best.flux), flux: best.flux, at: best.at };
}

function flareClass(flux: number): string {
  const bands: [number, string][] = [
    [1e-4, "X"],
    [1e-5, "M"],
    [1e-6, "C"],
    [1e-7, "B"],
    [1e-8, "A"],
  ];
  for (const [base, letter] of bands) {
    if (flux >= base) return `${letter}${(flux / base).toFixed(1)}`;
  }
  return "A0.0";
}

async function fetchCmes(signal: AbortSignal): Promise<Snapshot["cmes"]> {
  const url =
    `https://api.nasa.gov/DONKI/CME?startDate=${utcDate(-14)}` +
    `&endDate=${utcDate(0)}&api_key=${NASA_KEY}`;
  const data = asArray(await fetchJson(url, signal));
  const out: Snapshot["cmes"] = [];
  for (const raw of data) {
    const cme = asRecord(raw);
    if (!cme) continue;
    const analyses = asArray(cme["cmeAnalyses"])
      .map(asRecord)
      .filter((a): a is Record<string, unknown> => a !== null);
    const best = analyses.find((a) => a["isMostAccurate"] === true) ?? analyses[0];
    const note = (str(cme["note"]) ?? "").replace(/\s+/g, " ").trim();
    out.push({
      id: str(cme["activityID"]) ?? `cme-${out.length}`,
      startTime: normalizeDonkiTime(str(cme["startTime"]) ?? ""),
      speedKms: best ? num(best["speed"]) : null,
      sourceLocation: str(cme["sourceLocation"]),
      note: note.length > 280 ? `${note.slice(0, 277)}…` : note,
    });
  }
  return out.sort((a, b) => b.startTime.localeCompare(a.startTime)).slice(0, 8);
}

async function fetchStorms(signal: AbortSignal): Promise<Snapshot["storms"]> {
  const url =
    `https://api.nasa.gov/DONKI/GST?startDate=${utcDate(-30)}` +
    `&endDate=${utcDate(0)}&api_key=${NASA_KEY}`;
  const data = asArray(await fetchJson(url, signal));
  const out: Snapshot["storms"] = [];
  for (const raw of data) {
    const storm = asRecord(raw);
    if (!storm) continue;
    const kps = asArray(storm["allKpIndex"])
      .map((entry) => num(asRecord(entry)?.["kpIndex"]))
      .filter((k): k is number => k !== null);
    out.push({
      id: str(storm["gstID"]) ?? `gst-${out.length}`,
      startTime: normalizeDonkiTime(str(storm["startTime"]) ?? ""),
      peakKp: kps.length ? Math.max(...kps) : null,
      link: str(storm["link"]),
    });
  }
  return out.sort((a, b) => b.startTime.localeCompare(a.startTime)).slice(0, 6);
}

function normalizeDonkiTime(value: string): string {
  // DONKI times look like "2026-12-25T04:18Z".
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/.test(value)) return value.replace(/Z$/, ":00Z");
  return value;
}

// ---------- loose JSON helpers ----------

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export type { Ctx };
