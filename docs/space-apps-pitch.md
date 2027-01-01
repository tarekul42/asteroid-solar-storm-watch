# Asteroid & Solar Storm Watch — NASA Space Apps pitch draft

*Prepared 1 January 2027. A starting draft to adapt once the next Space Apps challenges and rules are announced — not a finished submission.*

## One line

Asteroid & Solar Storm Watch turns NASA and NOAA space data into a plain-language answer to one question: **is anything near Earth this week actually worth worrying about?**

## 30-second pitch

Headlines about asteroids and solar storms are built to alarm. The raw data behind them is public, but it speaks in lunar distances, Kp indices and flare classes that most people can't interpret. My app translates it: this week's asteroid passes plotted against the Earth–Moon distance, each one with its size, speed and hazard flag in everyday terms, alongside live solar activity — Kp, flare class, NOAA alerts and NASA coronal mass ejections. Instead of fear or jargon, you get a calm, sourced verdict on what's actually happening near Earth.

## The problem

- Near-Earth object data is open (NASA NeoWs, JPL close-approach data), but "0.016 AU" means nothing to a non-specialist.
- "Potentially hazardous" is a technical category based on size and orbit, not a prediction of impact — yet it reads like a warning.
- Solar storms genuinely can affect GPS, radio and power systems, but Kp and G-scales are opaque to the people who rely on those systems.
- The result: alarming headlines, no easy way to check them.

## What I built

- A plain-language Earth-status verdict at the top.
- An Earth–Moon distance scale plotting this week's asteroid passes (57 in the first live snapshot; closest, 2026 YM3, at 1.6 Moon-distances).
- Asteroid cards with distance, size comparisons, speed and hazard flags, plus search, filters, sorting and a save-to-watchlist.
- A solar storms view: NOAA Kp gauge with a 4-day chart, live flare class, NOAA alerts, NASA DONKI coronal mass ejections and recent geomagnetic storms.
- A Learn section explaining Moon-distances, the hazardous category, and the Kp/G-scale, with sources and method.
- Daily automatic refresh, refresh on open when stale, a manual Refresh button, and a copyable text briefing. If a feed fails, the last good readings are kept rather than showing blanks.

## Data and method

NASA NeoWs merged with JPL close-approach data (so small, close passers that one feed misses still appear), NASA DONKI for coronal mass ejections, and NOAA space-weather feeds for Kp, alerts and GOES X-ray flare class. Every number in the app traces to a named public source.

## Why it matters

Space agencies already publish this data for everyone. The missing piece is translation. A tool that lets a student, journalist or curious person check a scary headline in ten seconds — and understand *why* it's not scary, or when it genuinely matters — builds public trust in the science itself.

## Honest next steps before submitting

1. **Check the rules first.** Space Apps projects are normally built during the hackathon weekend in response to that year's challenges. Treat this app as a proven prototype and skills base; expect to rebuild or substantially adapt it to a chosen challenge, and disclose prior work as the rules require.
2. **Test with real people.** Put it in front of 5–10 non-experts, watch where they get confused, and fix that. Judges love evidence of user testing.
3. **Add one local angle.** For example, what a strong geomagnetic storm could mean for GPS-dependent work in your region, or a Bangla language option if that serves your audience.
4. **Record a 60-second demo** showing the headline-check moment: scary claim in, calm verdict out.
5. **Find one teammate.** A second person helps with design, storytelling or presenting — and some event formats require at least two members for global judging eligibility, so check the current rules.

## Timing note

The 2026 challenge ran 14–15 November 2026 and is closed; registration had opened in late August. The next cycle's dates and challenges were not announced as of 1 January 2027, so the practical plan is: improve and user-test now, watch for registration opening (historically late summer), then adapt to the announced challenges.
