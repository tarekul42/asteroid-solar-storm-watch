# Data Plan

## Context provenance
- `Build Asteroid & Solar Storm Watch` (verbatim request; the accepted proposal in parent conversation: "it translates raw NASA data into plain language — what's passing near Earth this week, how close in Moon-distances, whether it's actually hazardous, and whether a solar storm could affect GPS or communications")
- User wants a solo project that could earn NASA recognition (parent conversation) — so the app includes a visible Sources & method section, honest as-of timestamps, and plain-language explanations, not just raw numbers.
- Refresh trigger handed off: daily cron.

## Tested sources
### NASA NeoWs feed (api.nasa.gov, DEMO_KEY)
**Used by**: refreshWatch (asteroids slice)
**Test command**: `curl -s 'https://api.nasa.gov/neo/rest/v1/feed?start_date=2027-01-01&end_date=2027-01-03&api_key=DEMO_KEY'`
**Sample output**: element_count 19 for 3 days; each NEO: name "163454 (2002 RN129)", absolute_magnitude_h 19.11, estimated_diameter.meters min/max, is_potentially_hazardous_asteroid, close_approach_data[0] with miss_distance.lunar/kilometers, relative_velocity.kilometers_per_second, epoch_date_close_approach, nasa_jpl_url.
**Processing**: fetch today..today+6 (UTC), flatten all dates, keep closest approach per object, sort by miss distance; derive size comparison label from diameter midpoint. DEMO_KEY is rate-limited, so failures fall back to JPL CAD (below) and the cached snapshot is kept via refresh helpers.

### NASA/JPL SBDB Close Approach Data API (ssd-api.jpl.nasa.gov, no key)
**Used by**: refreshWatch (asteroid fallback + closest-approach cross-check)
**Test command**: `curl -s 'https://ssd-api.jpl.nasa.gov/cad.api?dist-max=0.05&date-min=2027-01-01&date-max=2027-01-08&sort=date'`
**Sample output**: count 8; fields des/cd/dist(AU)/v_rel(km/s)/h; e.g. "2026 YM3", 2027-Jan-02 05:10, dist 0.00411 AU (~1.6 lunar distances), v_rel 7.34, h 28.394.
**Processing**: only used when NeoWs fails; diameter estimated from H assuming albedo 0.14 and labeled as an estimate; hazardous flag shown as unknown rather than guessed.

### NASA DONKI CME + GST (api.nasa.gov, DEMO_KEY)
**Used by**: refreshWatch (solar events slice)
**Test command**: `curl -s 'https://api.nasa.gov/DONKI/CME?startDate=2026-12-25&endDate=2027-01-01&api_key=DEMO_KEY'` and same for GST with startDate=2026-12-01
**Sample output**: CME activityID/startTime/sourceLocation/note/cmeAnalyses[isMostAccurate].speed (e.g. 508 km/s); GST gstID/startTime/allKpIndex[{kpIndex 5.67, observedTime}]/link to DONKI.
**Processing**: last 14 days CMEs (cap 8, newest first, keep speed + source location + short note), last 30 days geomagnetic storms with peak Kp. DONKI FLR returned HTTP 404 on two attempts (2026-12-25..2027-01-01 and 2026-12-01..2027-01-01) — treated as unavailable; current flare class instead derived from NOAA GOES X-ray flux (below), and the UI never claims flare history it doesn't have.

### NOAA SWPC planetary K-index, alerts, GOES X-ray (services.swpc.noaa.gov, no key)
**Used by**: refreshWatch (space-weather slice)
**Test commands**: `curl -s 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'`, `.../products/alerts.json`, `.../json/goes/primary/xrays-1-day.json`
**Sample output**: Kp series 3-hourly {time_tag, Kp} latest 2.33 at 2026-12-31T21:00; alerts [{product_id K04W, issue_datetime, message with Potential Impacts}]; X-ray latest 0.1-0.8nm flux 5.3e-7 W/m² (= C5.3 class).
**Processing**: latest Kp + last ~3 days series for chart; Kp mapped to plain language (quiet <4, active 4, G1 storm 5, G2 6, G3 7, G4 8, G5 9) with GPS/radio/aurora impact text; alerts parsed for headline + impacts, capped at 5, deduped by product; X-ray flux converted to flare class letter+number (A/B/C/M/X decades).

## Long-term data behavior
- **Refresh policy**: daily scheduled refresh (handed-off trigger) via cron.add_artifact_action on refreshWatch; on open, client auto-refreshes when snapshot is >6h old (Kp/alerts move faster than asteroids, but one snapshot keeps slices consistent); manual Refresh button always available. Saved through refreshData so a failed fetch keeps the last good snapshot and records the error in the status line.
- **Growth**: snapshots table pruned to latest 5 rows; user watchlist (saved asteroid ids) is user-owned and never overwritten by refresh.
- **Ordering**: asteroids by miss distance ascending (closest first) with user-selectable sort (closest / soonest / largest / fastest) and filters (all / hazardous / within 10 lunar distances / saved).
- **Time semantics**: all source times UTC; close-approach instants rendered viewer-local with UTC shown in detail; snapshot as-of rendered viewer-local. Date windows computed in UTC to match source bucketing.

## Rejected approaches
- **Tried**: DONKI FLR for solar flare history.
  **Why rejected**: HTTP 404 from api.nasa.gov on two date ranges; replaced with live GOES X-ray flux → current flare class, which is fresher anyway.
- **Tried**: APOD hero image.
  **Why rejected**: upstream timeout on probe, and a stock space photo adds nothing to a data console; the hero is the Earth-status verdict + Earth–Moon distance scale drawn from the real data. No image slots.
