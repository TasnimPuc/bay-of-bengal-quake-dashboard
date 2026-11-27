# Bay of Bengal Earthquake Dashboard 🌏

![repo health](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/TasnimPuc/bd-rooftop-solar-calculator/main/.github/health/badge.json)

A live map and trend view of earthquakes around **Bangladesh, Myanmar, North-East India, the Andaman–Nicobar arc and
the Bay of Bengal**, in Bengali. Built only on free data (USGS) and free hosting (GitHub Pages + GitHub Actions).

**Live:** `https://<your-username>.github.io/bay-of-bengal-quake-dashboard/`

## Features
- **Map** (Leaflet + OpenStreetMap): circle size shows magnitude and colour shows depth. Click an event for time,
  depth, distance to the nearest Bangladeshi city and a link to the USGS event page.
- **Filters:** period (7 days → everything since 1973), minimum magnitude, and "within 300/600 km of" a city.
- **Trends:** magnitude over time, events per year (M ≥ 4.5 / 5 / 6), and the **Gutenberg–Richter** plot with an
  Aki–Utsu maximum-likelihood **b-value** (Mc by maximum curvature + 0.2, Shi & Bolt uncertainty). The page also shows
  the long-term yearly rate of M ≥ 6 and M ≥ 7 implied by the fit, with a clear "statistics, not a forecast" note.
- **Latest events table** with the nearest city and distance.
- **Real-time:** the page loads the stored catalogue and also queries USGS directly for the last 10 days, so new
  events appear without waiting for the next update.
- **Optional Telegram alert** (Bengali) for M ≥ 5.0 within 600 km of a Bangladeshi city. Each event is alerted once,
  and old events found during a backfill are never alerted.

## How it works
`src/main.py update` downloads the region from the USGS FDSN event service (M ≥ 4.0 since 1973, one request per year)
into `docs/data/history.json`. Later runs re-download only the last 45 days, because USGS revises recent magnitudes
and locations. The workflow commits the file every 3 hours, and the static page reads it.

## Setup
1. Push the repo to GitHub. Move `update.yml` and `ci.yml` into `.github/workflows/`.
2. **Actions → update-catalogue → Run workflow** with **full = true** once. This builds the catalogue in about 1–2 min.
3. **Settings → Pages → Deploy from a branch → `main` / `/docs`.**
4. *(optional alerts)* Add the secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`. Get the token from @BotFather;
   for the chat ID, message your bot and open `https://api.telegram.org/bot<TOKEN>/getUpdates`. Thresholds are in
   `config.toml`.

Run it locally: `pip install requests && python -m src.main update --full && python -m http.server -d docs 8000`.

## Tests
```bash
pip install requests pytest numpy && python -m pytest -q   # USGS + Telegram mocked: update/revision logic, alerts, b-value
node --test tests/*.test.js                                 # web helpers: b-value, merge, filters, G-R, charts
```

## Notes
- Data: U.S. Geological Survey ComCat (public domain). Map tiles © OpenStreetMap contributors.
- The catalogue is less complete for small events before the 1990s. The b-value uses only events above the estimated
  completeness magnitude.
- **Not an early-warning system.** Follow the Bangladesh Meteorological Department for official information.
- Code: MIT.
