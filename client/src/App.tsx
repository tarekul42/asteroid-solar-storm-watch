import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshStatusLine, SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";

type Watch = ApiResponse<typeof api, "getWatch">;
type Snapshot = NonNullable<Watch["snapshot"]>;
type Asteroid = Snapshot["asteroids"][number];
type Tab = "asteroids" | "solar" | "learn";
type SortKey = "closest" | "soonest" | "largest" | "fastest";
type FilterKey = "all" | "close" | "hazardous" | "saved";

const STALE_MS = 6 * 60 * 60 * 1000;

export function App() {
  const queryClient = useQueryClient();
  const watch = useQuery({ queryKey: ["watch"], queryFn: () => api.getWatch({}) });
  const [tab, setTab] = useState<Tab>("asteroids");
  const [sort, setSort] = useState<SortKey>("closest");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const autoRefreshed = useRef(false);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["watch"] });
  const refresh = useMutation({
    mutationFn: () => api.refreshWatch({}),
    onError: () => {},
    onSettled: invalidate,
  });
  const toggleSaved = useMutation({
    mutationFn: (a: Asteroid) => api.toggleSaved({ asteroidId: a.id, name: a.name }),
    onSettled: invalidate,
  });

  const snapshot = watch.data?.snapshot ?? null;
  const savedIds = useMemo(() => new Set(watch.data?.savedIds ?? []), [watch.data]);

  // Fetch on open when there is nothing cached or the snapshot is stale.
  useEffect(() => {
    if (!watch.data || autoRefreshed.current || refresh.isPending) return;
    const fetchedAt = watch.data.snapshot?.fetchedAt;
    const stale = !fetchedAt || Date.now() - new Date(fetchedAt).getTime() > STALE_MS;
    if (stale) {
      autoRefreshed.current = true;
      refresh.mutate();
    }
  }, [watch.data, refresh]);

  const asteroids = useMemo(() => {
    const all = snapshot?.asteroids ?? [];
    const filtered = all.filter((a) => {
      if (filter === "close" && a.lunar > 10) return false;
      if (filter === "hazardous" && a.hazardous !== true) return false;
      if (filter === "saved" && !savedIds.has(a.id)) return false;
      if (search && !a.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
    const size = (a: Asteroid) => a.diameterMaxM ?? 0;
    return [...filtered].sort((a, b) => {
      if (sort === "soonest") return a.approachAt.localeCompare(b.approachAt);
      if (sort === "largest") return size(b) - size(a);
      if (sort === "fastest") return b.velocityKms - a.velocityKms;
      return a.lunar - b.lunar;
    });
  }, [snapshot, filter, search, sort, savedIds]);

  const closest = useMemo(() => {
    const all = snapshot?.asteroids ?? [];
    return all.length ? [...all].sort((a, b) => a.lunar - b.lunar)[0] ?? null : null;
  }, [snapshot]);

  const jumpToAsteroid = (a: Asteroid) => {
    setTab("asteroids");
    setFilter("all");
    setSearch("");
    setExpandedId(a.id);
    requestAnimationFrame(() => {
      document
        .getElementById(`asteroid-${a.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  const copyBriefing = async () => {
    if (!snapshot) return;
    const text = briefingText(snapshot, closest);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="min-h-screen text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-16">
        <header className="flex items-start justify-between gap-3 pt-6">
          <div>
            <p className="font-mono text-xs tracking-widest text-[var(--accent)] uppercase">
              Near-Earth watch
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              Asteroids &amp; solar storms, in plain language
            </h1>
          </div>
          <button
            type="button"
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending}
            aria-label="Refresh space data"
            className="mt-1 flex shrink-0 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-mono text-xs text-[var(--text)] disabled:opacity-50"
          >
            <RefreshIcon spinning={refresh.isPending} />
            {refresh.isPending ? "Fetching…" : "Refresh"}
          </button>
        </header>

        <RefreshStatusLine
          status={watch.data?.status}
          mutation={refresh}
          className="mt-2 font-mono text-xs text-[var(--dim)]"
        />

        {watch.isPending && <LoadingState />}
        {watch.error && (
          <p role="alert" className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
            Couldn&apos;t load the watch data. Check your connection and tap Refresh.
          </p>
        )}

        {watch.data && !snapshot && (
          <section className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="text-lg font-medium">No readings yet</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {refresh.isPending
                ? "Fetching this week's close approaches from NASA and the latest space weather from NOAA…"
                : "The first fetch hasn't landed. Tap Refresh to pull this week's asteroid approaches and solar activity."}
            </p>
          </section>
        )}

        {snapshot && (
          <>
            <Verdict snapshot={snapshot} closest={closest} />
            {snapshot.sliceErrors.map((error) => (
              <p key={error} role="status" className="mt-3 font-mono text-xs text-[var(--solar)]">
                {error}
              </p>
            ))}
            <DistanceScale
              asteroids={snapshot.asteroids}
              onSelect={jumpToAsteroid}
            />

            <nav aria-label="Sections" className="sticky top-2 z-10 mt-6 flex gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] p-1">
              {(
                [
                  ["asteroids", `Asteroids (${snapshot.asteroids.length})`],
                  ["solar", "Solar storms"],
                  ["learn", "Learn"],
                ] as [Tab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-pressed={tab === key}
                  className={`flex-1 rounded-full px-2 py-2 text-sm font-medium transition-colors ${
                    tab === key
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "text-[var(--dim)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>

            {tab === "asteroids" && (
              <section aria-label="Asteroid close approaches" className="mt-5">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      ["all", "All"],
                      ["close", "Within 10 Moon-distances"],
                      ["hazardous", "Potentially hazardous"],
                      ["saved", "Saved"],
                    ] as [FilterKey, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      aria-pressed={filter === key}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                        filter === key
                          ? "border-[var(--accent)] text-[var(--accent)]"
                          : "border-[var(--border)] text-[var(--dim)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <label className="ml-auto flex items-center gap-2 font-mono text-xs text-[var(--dim)]">
                    Sort
                    <select
                      aria-label="Sort asteroids"
                      value={sort}
                      onChange={(e) => setSort(e.target.value as SortKey)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs text-[var(--text)]"
                    >
                      <option value="closest">Closest first</option>
                      <option value="soonest">Soonest first</option>
                      <option value="largest">Largest first</option>
                      <option value="fastest">Fastest first</option>
                    </select>
                  </label>
                </div>
                <input
                  type="search"
                  aria-label="Search asteroids by name"
                  placeholder="Search by name, e.g. 2026 YM3"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="mt-3 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm placeholder:text-[var(--faint)]"
                />
                <p className="mt-3 font-mono text-xs text-[var(--faint)]">
                  Close approaches in the next 7 days · distances in Moon-distances (1 = 384,400 km)
                  {snapshot.asteroidSource === "cad" &&
                    " · via JPL close-approach data (sizes estimated from brightness)"}
                  {snapshot.asteroidSource === "merged" &&
                    " · NASA NeoWs + JPL close-approach data merged"}
                </p>

                {asteroids.length === 0 ? (
                  <p className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
                    {filter === "saved"
                      ? "Nothing saved yet. Tap the star on any asteroid to keep an eye on it here."
                      : "No asteroids match this filter this week."}
                  </p>
                ) : (
                  <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                    {asteroids.map((a) => (
                      <AsteroidCard
                        key={a.id}
                        asteroid={a}
                        saved={savedIds.has(a.id)}
                        expanded={expandedId === a.id}
                        onToggleExpand={() =>
                          setExpandedId(expandedId === a.id ? null : a.id)
                        }
                        onToggleSaved={() => toggleSaved.mutate(a)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            )}

            {tab === "solar" && <SolarSection snapshot={snapshot} />}
            {tab === "learn" && <LearnSection />}

            <footer className="mt-10 border-t border-[var(--border)] pt-5">
              <button
                type="button"
                onClick={copyBriefing}
                className="rounded-full bg-[var(--solar)] px-4 py-2.5 text-sm font-semibold text-[#2b1a02]"
              >
                {copied ? "Briefing copied" : "Copy today's briefing"}
              </button>
              <p className="mt-4 font-mono text-xs leading-relaxed text-[var(--faint)]">
                Sources: NASA NeoWs &amp; JPL Small-Body Database (asteroids), NASA DONKI
                (coronal mass ejections, geomagnetic storms), NOAA Space Weather Prediction
                Center (Kp index, alerts, GOES X-ray). Updated daily and on refresh; every
                reading shows when it was taken.
              </p>
            </footer>
          </>
        )}
      </main>
    </div>
  );
}

// ---------- verdict + distance scale ----------

function Verdict({ snapshot, closest }: { snapshot: Snapshot; closest: Asteroid | null }) {
  const kp = snapshot.kpLatest;
  const level = kpLevel(kp);
  const hazardousCount = snapshot.asteroids.filter((a) => a.hazardous).length;
  const closeCount = snapshot.asteroids.filter((a) => a.lunar <= 10).length;

  const asteroidLine = closest
    ? closest.lunar < 1
      ? `The closest pass this week, ${closest.name}, slips inside the Moon's orbit at ${fmt(closest.lunar, 2)} Moon-distances (${fmtKm(closest.km)} away) ${relativeDay(closest.approachAt)} — a tracked miss, not an impact.`
      : `The closest pass this week is ${closest.name} at ${fmt(closest.lunar, 1)} Moon-distances ${relativeDay(closest.approachAt)}.`
    : "No close approaches are on the board this week.";
  const solarLine =
    kp === null
      ? "Space-weather readings are unavailable right now."
      : kp >= 5
        ? `A geomagnetic storm is under way (Kp ${fmt(kp, 1)}): auroras may push further from the poles and GPS can wobble.`
        : kp >= 4
          ? `Earth's magnetic field is unsettled (Kp ${fmt(kp, 1)}): auroras possible at high latitudes, minor GPS noise.`
          : `Earth's magnetic field is quiet (Kp ${fmt(kp, 1)}): no storm effects expected.`;

  return (
    <section aria-label="Earth status summary" className="mt-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
      <p className="font-mono text-xs tracking-widest text-[var(--dim)] uppercase">
        Earth status · {formatDateTime(snapshot.fetchedAt)}
      </p>
      <p className="mt-2 text-lg leading-snug font-medium">
        {asteroidLine} {solarLine}
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        <Stat
          label="Closest pass"
          value={closest ? `${fmt(closest.lunar, 1)} LD` : "—"}
          sub={closest ? closest.name : "none this week"}
          color="var(--accent)"
        />
        <Stat
          label="Within 10 LD"
          value={String(closeCount)}
          sub={`${hazardousCount} hazardous*`}
          color="var(--accent)"
        />
        <Stat
          label="Kp index"
          value={kp === null ? "—" : fmt(kp, 1)}
          sub={level.label}
          color={level.color}
        />
      </dl>
      <p className="mt-3 text-xs text-[var(--faint)]">
        *“Potentially hazardous” is a long-term tracking category (large + orbit crosses
        Earth's neighbourhood), not a warning about this week's pass. See Learn.
      </p>
    </section>
  );
}

function Stat({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div className="rounded-xl bg-[var(--surface-2)] px-3 py-2.5">
      <dt className="font-mono text-[11px] tracking-wide text-[var(--dim)] uppercase">{label}</dt>
      <dd className="font-mono text-xl font-semibold" style={{ color }}>{value}</dd>
      <dd className="text-xs break-words text-[var(--dim)]">{sub}</dd>
    </div>
  );
}

const SCALE_MAX_LD = 60;
const scalePos = (lunar: number) =>
  Math.min(100, Math.sqrt(Math.min(lunar, SCALE_MAX_LD) / SCALE_MAX_LD) * 100);

function DistanceScale({
  asteroids,
  onSelect,
}: {
  asteroids: Asteroid[];
  onSelect: (a: Asteroid) => void;
}) {
  const plotted = asteroids.filter((a) => a.lunar <= SCALE_MAX_LD);
  const beyond = asteroids.length - plotted.length;
  return (
    <section aria-label="Distance scale" className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">How close is close?</h2>
        <p className="font-mono text-[11px] text-[var(--faint)]">tap a dot for the asteroid</p>
      </div>
      <div className="relative mt-8 mb-2 h-10">
        <div className="absolute top-1/2 right-0 left-0 h-px bg-[var(--border)]" />
        {/* Earth */}
        <div className="absolute top-1/2 left-0 -translate-x-1/2 -translate-y-1/2">
          <div className="h-3.5 w-3.5 rounded-full bg-[#4da3ff] shadow-[0_0_10px_rgba(77,163,255,0.8)]" />
          <span className="absolute top-4 left-0 font-mono text-[11px] text-[var(--dim)]">Earth</span>
        </div>
        {/* Moon orbit */}
        <div
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${scalePos(1)}%` }}
        >
          <div className="h-2.5 w-2.5 rounded-full bg-[#d7deeb]" />
          <span className="absolute bottom-4 left-1/2 -translate-x-1/2 font-mono text-[11px] whitespace-nowrap text-[var(--dim)]">
            Moon · 1 LD
          </span>
        </div>
        {[5, 10, 25, 60].map((tick) => (
          <div
            key={tick}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${scalePos(tick)}%` }}
          >
            <div className="mx-auto h-2 w-px bg-[var(--faint)]" />
            <span className="absolute top-4 left-1/2 -translate-x-1/2 font-mono text-[11px] text-[var(--faint)]">
              {tick}
            </span>
          </div>
        ))}
        {plotted.map((a, i) => (
          <button
            key={a.id}
            type="button"
            onClick={() => onSelect(a)}
            aria-label={`${a.name}, ${fmt(a.lunar, 1)} Moon-distances away`}
            className="absolute top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
            style={{ left: `${scalePos(a.lunar)}%`, zIndex: plotted.length - i }}
          >
            <span
              className="block h-2.5 w-2.5 rounded-full"
              style={{
                background: a.hazardous ? "var(--solar)" : "var(--accent)",
                boxShadow: `0 0 8px ${a.hazardous ? "rgba(255,180,84,0.9)" : "rgba(94,225,230,0.9)"}`,
              }}
            />
          </button>
        ))}
      </div>
      <p className="mt-6 text-xs text-[var(--dim)]">
        Each dot is an asteroid passing Earth this week, plotted by its closest distance
        (square-root scale so near passes stay readable). Amber dots are in NASA&apos;s
        potentially-hazardous tracking category.
        {beyond > 0 && ` ${beyond} more pass beyond ${SCALE_MAX_LD} Moon-distances.`}
      </p>
    </section>
  );
}

// ---------- asteroid cards ----------

function AsteroidCard({
  asteroid: a,
  saved,
  expanded,
  onToggleExpand,
  onToggleSaved,
}: {
  asteroid: Asteroid;
  saved: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleSaved: () => void;
}) {
  const sizeMid =
    a.diameterMinM !== null && a.diameterMaxM !== null
      ? (a.diameterMinM + a.diameterMaxM) / 2
      : (a.diameterMaxM ?? a.diameterMinM);
  return (
    <li
      id={`asteroid-${a.id}`}
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-mono text-base font-semibold">{a.name}</h3>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {formatDateTime(a.approachAt)} · {relativeTime(a.approachAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleSaved}
          aria-label={saved ? `Remove ${a.name} from saved` : `Save ${a.name} to watchlist`}
          aria-pressed={saved}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)]"
        >
          <StarIcon filled={saved} />
        </button>
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className="font-mono text-3xl font-semibold text-[var(--accent)]">
          {fmt(a.lunar, a.lunar < 10 ? 2 : 1)}
        </span>
        <span className="font-mono text-xs text-[var(--dim)]">
          Moon-distances · {fmtKm(a.km)}
        </span>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {a.lunar < 1
          ? "Passes inside the Moon's orbit — still a wide miss in human terms."
          : a.lunar <= 5
            ? "A genuinely close pass by cosmic standards, and a comfortable miss."
            : a.lunar <= 20
              ? "Well outside the Moon's orbit."
              : "A distant flyby — tracked because we can, not because it's near."}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs">
        <div className="rounded-lg bg-[var(--surface-2)] px-2.5 py-2">
          <dt className="text-[var(--faint)] uppercase">Size</dt>
          <dd className="mt-0.5 text-sm text-[var(--text)]">
            {sizeMid !== null ? `≈ ${fmtSize(sizeMid)}` : "unknown"}
            {a.sizeEstimated && sizeMid !== null ? " (est.)" : ""}
          </dd>
          {sizeMid !== null && <dd className="text-[var(--dim)]">{sizeComparison(sizeMid)}</dd>}
        </div>
        <div className="rounded-lg bg-[var(--surface-2)] px-2.5 py-2">
          <dt className="text-[var(--faint)] uppercase">Speed</dt>
          <dd className="mt-0.5 text-sm text-[var(--text)]">{fmt(a.velocityKms, 1)} km/s</dd>
          <dd className="text-[var(--dim)]">{fmt(a.velocityKms * 3600, 0)} km/h</dd>
        </div>
      </dl>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {a.hazardous === true && <Badge color="var(--solar)">Potentially hazardous*</Badge>}
        {a.hazardous === false && <Badge color="var(--ok)">Not in hazardous category</Badge>}
        {a.hazardous === null && <Badge color="var(--dim)">Hazard category unknown</Badge>}
        {a.sentry && <Badge color="var(--danger)">On Sentry impact-watch list</Badge>}
        {saved && <Badge color="var(--accent)">Saved</Badge>}
      </div>

      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={expanded}
        className="mt-3 font-mono text-xs text-[var(--accent)]"
      >
        {expanded ? "Hide details" : "What does this mean?"}
      </button>
      {expanded && (
        <div className="mt-2 space-y-2 text-sm leading-relaxed text-[var(--dim)]">
          <p>
            At closest approach {a.name} will be {fmtKm(a.km)} from Earth —{" "}
            {a.lunar < 1
              ? `about ${fmt(a.lunar * 100, 0)}% of the way to the Moon.`
              : `${fmt(a.lunar, 1)} times farther than the Moon.`}{" "}
            Its path is computed from telescope observations; this is a predicted flyby,
            not a collision course.
          </p>
          {a.diameterMinM !== null && a.diameterMaxM !== null && !a.sizeEstimated && (
            <p>
              Estimated diameter {fmtSize(a.diameterMinM)}–{fmtSize(a.diameterMaxM)} (from
              its brightness; the range reflects unknown surface reflectivity).
            </p>
          )}
          {a.sizeEstimated && (
            <p>Size is estimated from its brightness assuming a typical rocky surface.</p>
          )}
          {a.hazardous === true && (
            <p>
              “Potentially hazardous” means it is large (roughly 140 m+) and its orbit
              crosses within 0.05 AU of Earth&apos;s orbit, so NASA keeps precise track of
              it over decades. It does not mean this pass is dangerous.
            </p>
          )}
          {a.sentry && (
            <p>
              This object is on NASA&apos;s Sentry list, which monitors the small set of
              asteroids with any computed future impact possibility. Inclusion means
              “keep measuring”, and objects routinely leave the list as orbits sharpen.
            </p>
          )}
          <p className="font-mono text-xs">
            Closest approach (UTC): {formatUtc(a.approachAt)}
            {a.absoluteMagnitude !== null && ` · H ${fmt(a.absoluteMagnitude, 1)}`}
          </p>
          {a.jplUrl && (
            <a
              href={a.jplUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-block font-mono text-xs text-[var(--accent)] underline"
            >
              Orbit details at NASA JPL ↗
            </a>
          )}
        </div>
      )}
    </li>
  );
}

function Badge({ children, color }: { children: string; color: string }) {
  return (
    <span
      className="rounded-full border px-2 py-0.5 font-mono text-[11px]"
      style={{ borderColor: color, color }}
    >
      {children}
    </span>
  );
}

// ---------- solar section ----------

function SolarSection({ snapshot }: { snapshot: Snapshot }) {
  const kp = snapshot.kpLatest;
  const level = kpLevel(kp);
  return (
    <section aria-label="Solar storms and space weather" className="mt-5 space-y-4">
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Geomagnetic activity now</h2>
          {snapshot.kpLatestAt && (
            <p className="font-mono text-[11px] text-[var(--faint)]">
              NOAA reading {formatDateTime(snapshot.kpLatestAt)}
            </p>
          )}
        </div>
        <div className="mt-2 flex items-baseline gap-3">
          <span className="font-mono text-5xl font-semibold" style={{ color: level.color }}>
            {kp === null ? "—" : fmt(kp, 1)}
          </span>
          <div>
            <p className="font-medium" style={{ color: level.color }}>{level.label}</p>
            <p className="font-mono text-xs text-[var(--dim)]">Kp index · 0 quiet → 9 extreme storm</p>
          </div>
        </div>
        <div className="mt-4 flex gap-1" role="img" aria-label={`Kp gauge showing ${kp === null ? "no reading" : fmt(kp, 1)} of 9`}>
          {Array.from({ length: 9 }, (_, i) => (
            <div
              key={i}
              className="h-2.5 flex-1 rounded-full"
              style={{
                background:
                  kp !== null && kp > i ? kpColor(i + 1) : "var(--surface-2)",
              }}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between font-mono text-[11px] text-[var(--faint)]">
          <span>0</span><span>4 active</span><span>5 storm (G1)</span><span>9 (G5)</span>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">{level.impacts}</p>

        {snapshot.kpSeries.length > 1 && (
          <>
            <h3 className="mt-5 font-mono text-xs tracking-wide text-[var(--dim)] uppercase">
              Last {Math.round(snapshot.kpSeries.length / 8)} days · 3-hourly Kp
            </h3>
            <div className="mt-2 flex h-24 items-end gap-[2px]" role="img" aria-label="Bar chart of recent Kp readings">
              {snapshot.kpSeries.map((point) => (
                <div
                  key={point.t}
                  title={`${formatDateTime(point.t)} · Kp ${fmt(point.kp, 1)}`}
                  className="min-w-0 flex-1 rounded-t-sm"
                  style={{
                    height: `${Math.max(4, (point.kp / 9) * 100)}%`,
                    background: kpColor(point.kp),
                    opacity: 0.9,
                  }}
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[11px] text-[var(--faint)]">
              <span>{formatDay(snapshot.kpSeries[0]?.t ?? "")}</span>
              <span>storm threshold Kp 5</span>
              <span>{formatDay(snapshot.kpSeries[snapshot.kpSeries.length - 1]?.t ?? "")}</span>
            </div>
          </>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-sm font-semibold">Solar X-ray output now</h2>
          <p className="mt-2 font-mono text-4xl font-semibold text-[var(--solar)]">
            {snapshot.flareClass ?? "—"}
          </p>
          <p className="mt-1 font-mono text-xs text-[var(--dim)]">
            flare class · GOES satellite
            {snapshot.flareAt && ` · ${formatDateTime(snapshot.flareAt)}`}
          </p>
          <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
            {flareExplanation(snapshot.flareClass)}
          </p>
          <p className="mt-2 font-mono text-[11px] text-[var(--faint)]">
            A &lt; B &lt; C &lt; M &lt; X — each letter is 10× the X-ray energy.
          </p>
        </div>

        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-sm font-semibold">Recent geomagnetic storms</h2>
          {snapshot.storms.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">
              No geomagnetic storms recorded by NASA DONKI in the last 30 days.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {snapshot.storms.map((storm) => (
                <li key={storm.id} className="flex items-baseline justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{formatDateTime(storm.startTime)}</p>
                    {storm.link && (
                      <a href={storm.link} target="_blank" rel="noreferrer" className="font-mono text-[11px] text-[var(--accent)] underline">
                        DONKI record ↗
                      </a>
                    )}
                  </div>
                  <span className="font-mono text-sm" style={{ color: kpColor(storm.peakKp ?? 0) }}>
                    peak Kp {storm.peakKp === null ? "—" : fmt(storm.peakKp, 1)}
                    {storm.peakKp !== null && storm.peakKp >= 5
                      ? ` · G${Math.min(5, Math.floor(storm.peakKp) - 4)}`
                      : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {snapshot.alerts.length > 0 && (
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-sm font-semibold">NOAA space-weather alerts in effect</h2>
          <ul className="mt-3 space-y-4">
            {snapshot.alerts.map((alert) => (
              <li key={alert.id} className="border-l-2 border-[var(--solar)] pl-3">
                <p className="text-sm font-medium">{alert.headline}</p>
                <p className="font-mono text-[11px] text-[var(--faint)]">
                  issued {formatDateTime(alert.issuedAt)}
                </p>
                {alert.impacts && (
                  <p className="mt-1 text-sm text-[var(--dim)]">{alert.impacts}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-sm font-semibold">Coronal mass ejections · last 14 days</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          CMEs are billion-tonne clouds of charged particles blown off the Sun. Only ones
          aimed at Earth can spark geomagnetic storms, typically 1–3 days after eruption.
        </p>
        {snapshot.cmes.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--dim)]">No CMEs recorded in the last 14 days.</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {snapshot.cmes.map((cme) => (
              <li key={cme.id} className="rounded-xl bg-[var(--surface-2)] p-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-mono text-sm font-medium">{formatDateTime(cme.startTime)}</p>
                  <p className="font-mono text-xs text-[var(--solar)]">
                    {cme.speedKms !== null ? `${fmt(cme.speedKms, 0)} km/s` : "speed n/a"}
                    {cme.sourceLocation ? ` · from ${cme.sourceLocation}` : ""}
                  </p>
                </div>
                {cme.note && <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">{cme.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

// ---------- learn ----------

function LearnSection() {
  return (
    <section aria-label="Learn and sources" className="mt-5 space-y-4">
      <LearnCard title="What is a Moon-distance (LD)?">
        <p>
          The Moon orbits about 384,400 km from Earth. Astronomers measure asteroid flybys
          in multiples of that distance because kilometres stop meaning anything at this
          scale: 1 LD is the Moon, 10 LD is roughly 3.8 million km, and the Sun is about
          390 LD away. A pass inside 1 LD is noteworthy; it is still hundreds of thousands
          of kilometres of empty space.
        </p>
      </LearnCard>
      <LearnCard title="“Potentially hazardous” does not mean dangerous now">
        <p>
          NASA applies the label to asteroids at least ~140 m across whose orbits cross
          within 0.05 AU (about 7.5 million km) of Earth&apos;s orbit. It is a
          bookkeeping category for objects worth tracking precisely over decades — most
          will never come near us, and none of this week&apos;s passes is an impact risk.
          The separate Sentry list is where the tiny set of objects with any computed
          future impact chance is monitored.
        </p>
      </LearnCard>
      <LearnCard title="The Kp index and G-scale storms">
        <ul className="space-y-1.5">
          <li><Mono>Kp 0–3</Mono> Quiet. Nothing to notice.</li>
          <li><Mono>Kp 4</Mono> Active. Auroras possible at high latitudes.</li>
          <li><Mono>Kp 5 · G1</Mono> Minor storm. Weak power-grid fluctuations, auroras in Canada/Alaska-type latitudes, minor satellite drag.</li>
          <li><Mono>Kp 6 · G2</Mono> Moderate. Auroras further south, HF radio fading near the poles, GPS errors grow.</li>
          <li><Mono>Kp 7 · G3</Mono> Strong. Voltage corrections on power grids, satellite surface charging, auroras at mid-latitudes.</li>
          <li><Mono>Kp 8 · G4</Mono> Severe. Widespread voltage problems possible, satellite tracking issues, auroras far from the poles.</li>
          <li><Mono>Kp 9 · G5</Mono> Extreme. The 1859 Carrington event class; grid collapses and blackouts possible. Rare — a few per solar cycle at most.</li>
        </ul>
      </LearnCard>
      <LearnCard title="Solar flare classes (A, B, C, M, X)">
        <p>
          Flares are ranked by X-ray brightness measured by NOAA&apos;s GOES satellites.
          Each letter is ten times stronger than the last: C-class flares are common and
          mostly harmless, M-class can briefly black out HF radio on the sunlit side of
          Earth, and X-class are the major events that can accompany Earth-directed CMEs.
          The number after the letter scales within the class (M2 is twice M1).
        </p>
      </LearnCard>
      <LearnCard title="What a solar storm can actually affect">
        <ul className="list-disc space-y-1.5 pl-5">
          <li><strong className="text-[var(--text)]">GPS &amp; navigation:</strong> ionospheric disturbance adds metres of positioning error.</li>
          <li><strong className="text-[var(--text)]">Radio:</strong> HF (shortwave) blackouts on the sunlit side during strong flares.</li>
          <li><strong className="text-[var(--text)]">Power grids:</strong> induced currents in long transmission lines during G3+ storms.</li>
          <li><strong className="text-[var(--text)]">Satellites:</strong> increased atmospheric drag and surface charging.</li>
          <li><strong className="text-[var(--text)]">Auroras:</strong> the visible upside — pushed to lower latitudes as Kp rises.</li>
        </ul>
      </LearnCard>
      <LearnCard title="Sources & method">
        <ul className="space-y-2">
          <li>
            <strong className="text-[var(--text)]">Asteroids:</strong> NASA NeoWs feed
            (next 7 days of close approaches, sizes, hazard flags), with the JPL
            Small-Body Database close-approach API as fallback. Distances converted to
            Moon-distances at 384,400 km.
          </li>
          <li>
            <strong className="text-[var(--text)]">Solar events:</strong> NASA DONKI
            (CMEs from the last 14 days, geomagnetic storms from the last 30).
          </li>
          <li>
            <strong className="text-[var(--text)]">Live conditions:</strong> NOAA Space
            Weather Prediction Center — planetary Kp index, active alerts, and GOES
            X-ray flux converted to flare class.
          </li>
          <li>
            Data refreshes daily and whenever you tap Refresh. If a feed is unreachable,
            the last good readings stay on screen with a note — numbers are never
            invented to fill a gap.
          </li>
        </ul>
      </LearnCard>
    </section>
  );
}

function LearnCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <article className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{children}</div>
    </article>
  );
}

function Mono({ children }: { children: string }) {
  return <span className="font-mono text-[var(--solar)]">{children}</span>;
}

// ---------- helpers ----------

function LoadingState() {
  return (
    <div className="mt-8 space-y-3" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-28 animate-pulse rounded-[var(--radius)] bg-[var(--surface)]" />
      ))}
    </div>
  );
}

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      className={spinning ? "animate-spin" : ""}
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill={filled ? "var(--solar)" : "none"}
      stroke={filled ? "var(--solar)" : "var(--dim)"}
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />
    </svg>
  );
}

function fmt(value: number, digits: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtKm(km: number): string {
  if (km >= 1_000_000) return `${fmt(km / 1_000_000, 2)} million km`;
  return `${fmt(Math.round(km), 0)} km`;
}

function fmtSize(meters: number): string {
  if (meters >= 1000) return `${fmt(meters / 1000, 2)} km`;
  return `${fmt(Math.round(meters), 0)} m`;
}

function sizeComparison(meters: number): string {
  if (meters < 8) return "about a car";
  if (meters < 15) return "about a bus";
  if (meters < 30) return "about a house";
  if (meters < 60) return "half a football pitch";
  if (meters < 120) return "about a football pitch";
  if (meters < 250) return "two football pitches";
  if (meters < 600) return "a skyscraper lying down";
  if (meters < 1200) return "nearly a kilometre of rock";
  return "a small mountain";
}

function kpColor(kp: number): string {
  if (kp >= 7) return "var(--danger)";
  if (kp >= 5) return "#ff9f43";
  if (kp >= 4) return "var(--solar)";
  return "var(--ok)";
}

function kpLevel(kp: number | null): { label: string; color: string; impacts: string } {
  if (kp === null)
    return { label: "No reading", color: "var(--dim)", impacts: "The NOAA Kp feed didn't answer on the last refresh." };
  if (kp >= 9)
    return { label: "G5 · Extreme storm", color: "var(--danger)", impacts: "Extreme geomagnetic storm: power-grid collapse and blackouts possible, satellite and GPS disruption widespread, auroras visible far from the poles." };
  if (kp >= 8)
    return { label: "G4 · Severe storm", color: "var(--danger)", impacts: "Severe storm: widespread voltage problems possible, satellite tracking degraded, auroras pushed to low latitudes." };
  if (kp >= 7)
    return { label: "G3 · Strong storm", color: "#ff9f43", impacts: "Strong storm: voltage corrections needed on power grids, satellite surface charging, GPS errors, auroras at mid-latitudes." };
  if (kp >= 6)
    return { label: "G2 · Moderate storm", color: "#ff9f43", impacts: "Moderate storm: auroras further from the poles, HF radio fading at high latitudes, growing GPS error." };
  if (kp >= 5)
    return { label: "G1 · Minor storm", color: "var(--solar)", impacts: "Minor storm: weak power-grid fluctuations, minor satellite drag, auroras at high latitudes such as Canada and Alaska." };
  if (kp >= 4)
    return { label: "Active", color: "var(--solar)", impacts: "Unsettled magnetic field: auroras possible at high latitudes and slight GPS noise, but no storm effects." };
  return { label: "Quiet", color: "var(--ok)", impacts: "Earth's magnetic field is calm. GPS, radio and power systems are unaffected; auroras stay near the poles." };
}

function flareExplanation(flareClass: string | null): string {
  if (!flareClass) return "No X-ray reading on the last refresh.";
  const letter = flareClass[0];
  if (letter === "X")
    return "An X-class flare is in progress — the strongest category. Expect HF radio blackouts on the sunlit side of Earth and watch for an accompanying CME.";
  if (letter === "M")
    return "An M-class flare is under way: brief HF radio blackouts are possible on the sunlit side of Earth.";
  if (letter === "C")
    return "C-class output is the Sun's everyday background chatter — noticeable to instruments, harmless on the ground.";
  return "The Sun is quiet in X-rays right now — well below flare levels that affect Earth.";
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function formatDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function relativeTime(iso: string): string {
  const diff = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diff);
  const hours = Math.round(abs / 3_600_000);
  const label =
    abs < 3_600_000
      ? `${Math.max(1, Math.round(abs / 60_000))} min`
      : hours < 48
        ? `${hours} h`
        : `${Math.round(hours / 24)} days`;
  return diff >= 0 ? `in ${label}` : `${label} ago`;
}

function relativeDay(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(d) - startOf(today)) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  if (days > 1) return `on ${d.toLocaleDateString("en-GB", { weekday: "long" })}`;
  return `${Math.abs(days)} days ago`;
}

function briefingText(snapshot: Snapshot, closest: Asteroid | null): string {
  const kp = snapshot.kpLatest;
  const level = kpLevel(kp);
  const lines = [
    `Asteroid & Solar Storm Watch — ${formatDateTime(snapshot.fetchedAt)}`,
    "",
    closest
      ? `Closest asteroid this week: ${closest.name} passes ${fmt(closest.lunar, 2)} Moon-distances away (${fmtKm(closest.km)}) ${relativeDay(closest.approachAt)}.`
      : "No asteroid close approaches this week.",
    `${snapshot.asteroids.length} tracked approaches in the next 7 days; ${snapshot.asteroids.filter((a) => a.lunar <= 10).length} within 10 Moon-distances.`,
    "",
    kp === null
      ? "Geomagnetic activity: no current reading."
      : `Geomagnetic activity: Kp ${fmt(kp, 1)} (${level.label}). ${level.impacts}`,
    snapshot.flareClass
      ? `Solar X-ray output: ${snapshot.flareClass}-class. ${flareExplanation(snapshot.flareClass)}`
      : "",
    snapshot.alerts[0] ? `NOAA alert: ${snapshot.alerts[0].headline}` : "",
    "",
    "Data: NASA NeoWs / JPL, NASA DONKI, NOAA SWPC.",
  ];
  return lines.filter((l) => l !== "").join("\n");
}
