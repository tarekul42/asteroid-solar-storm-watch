<p align="center">
  <img src="assets/banner.svg" alt="Asteroid & Solar Storm Watch — NASA and NOAA space data, in plain language" width="100%">
</p>

# Asteroid & Solar Storm Watch

![Status: prototype](https://img.shields.io/badge/status-prototype-blue)
![Data: NASA + NOAA](https://img.shields.io/badge/data-NASA%20%2B%20NOAA-orange)
![Built with React and TypeScript](https://img.shields.io/badge/built%20with-React%20%2B%20TypeScript-61dafb)
![Licence: MIT](https://img.shields.io/badge/licence-MIT-green)

Asteroid & Solar Storm Watch turns NASA and NOAA space data into a plain-language answer to one question: **is anything near Earth this week actually worth worrying about?**

Built by Tarekul as a solo project, with the aim of developing it further for opportunities such as the NASA Space Apps Challenge.

## What it does

- Shows a plain-language Earth-status verdict.
- **Headline Checker:** paste a scary asteroid or solar-storm headline (or an asteroid name) and get a calm, sourced verdict — what it is, how close and how big, what "potentially hazardous" actually means, and whether to worry.
- Plots this week's asteroid close approaches against the Earth–Moon distance.
- Lists asteroid distance, estimated size, speed and hazard flags, with search, filters, sorting and a watchlist.
- Shows solar-storm activity: NOAA Kp index, flare class, NOAA alerts, NASA DONKI coronal mass ejections and recent geomagnetic storms.
- Includes a Learn section explaining Moon-distances, the "potentially hazardous" category and the Kp/G-scale.
- Refreshes daily, refreshes on open when data is stale, and keeps the last good readings if a feed fails.

## Data sources

- NASA NeoWs near-Earth object feed
- NASA/JPL close-approach data
- NASA DONKI (coronal mass ejections and geomagnetic storms)
- NOAA space-weather feeds (Kp index, alerts and GOES X-ray flare class)

Every number in the app traces to a named public source. See [DATA-PLAN.md](DATA-PLAN.md) for the data plan.

## Project structure

- `client/` — React + TypeScript front end
- `server/` — server actions that fetch and merge the NASA/NOAA feeds
- `drizzle/` — database migrations for snapshots and saved asteroids
- `docs/space-apps-pitch.md` — NASA Space Apps pitch draft
- `docs/user-testing-plan.md` — plan for testing with non-expert users

## Status and notes

This is a working prototype first built as a Muse space. The `@hatch/space-sdk` dependency in `package.json` points to a local Muse runtime package, so the app does not yet build standalone outside that environment. Porting it to a standalone web deployment is a planned next step.

## Roadmap

- [x] Working prototype with daily NASA/NOAA data refresh
- [x] Public GitHub repository
- [x] Headline Checker for asteroid and solar-storm headlines
- [ ] User testing with non-experts; fix the biggest points of confusion
- [ ] Short demo video
- [ ] Standalone web deployment
- [ ] Adapt to a future NASA Space Apps challenge, disclosing prior work as the rules require

## Contributing

Feedback on clarity, data accuracy and accessibility is welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Released under the [MIT Licence](LICENSE).

## Disclaimer

This is an educational project. It is not affiliated with or endorsed by NASA or NOAA, and it is not an official warning system. For authoritative information, use NASA and NOAA sources directly.
