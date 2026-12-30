# NomSpin 🎡 (where2eat)

Can't decide where your group should eat? Spin the wheel.

where2eat finds real restaurants, cafes, and fast food spots near your current
location and lets you spin a roulette wheel to randomly pick one — perfect for
settling the "where should we eat" debate at the office or with friends.

## Features

- **Uses your current location** via the browser Geolocation API, shows the
  detected address (reverse-geocoded via [Nominatim](https://nominatim.org)),
  and pulls nearby eating places through a tiered chain, each one a fallback
  for the last:
  1. **Google Places** (New Nearby Search) - best coverage and real ratings,
     used when a `GOOGLE_PLACES_API_KEY` is configured (see Deployment
     below). Skipped silently, no error, when it isn't - the app is fully
     usable without it.
  2. **Overpass** (OpenStreetMap, no API key needed) - queries three
     independent mirrors in parallel.
  3. If every Overpass mirror is unreachable directly (some ISPs filter
     these specific domains), retries through a same-origin Cloudflare Pages
     Function that forwards the request from Cloudflare's own network
     instead.
  4. **Nominatim POI search** (separate OSM infrastructure, so it can work
     even when Overpass specifically can't).
  5. Demo data, only if literally everything above failed.
- **Remembers your last location** in the browser, so if a fresh GPS fix ever
  fails, it falls back to where it found you last instead of a generic demo
  spot.
- **Google Map of the wheel** (optional, needs `VITE_GOOGLE_MAPS_API_KEY`, see
  Deployment) - an interactive map with your location and a numbered pin for
  every place on the wheel, colored to match its slice. Tap a pin for details
  and an "Open in Google Maps" link; after a spin the map zooms to the
  winner. Hidden entirely when no key is configured.
- **Spin to decide** — an animated wheel randomly picks one place from the
  nearby list.
- **Configurable** via the ⚙️ settings button:
  - Search radius (default 1000 m / 1 km)
  - Budget per person (default $10) and group size (default 4) — shown with
    your results as a reminder for the group
  - Place types to include (restaurant, fast food, cafe, bar/pub, food court —
    all on by default)
  - Max places on the wheel (default 16), and whether the cut is by
    **nearest** (default) or **highest rated** — rating data is sparse in
    OSM, so unrated places just fall back to nearest
  - Cuisine filter, built from whatever cuisines are actually nearby
  - **Language: English or 中文 (Simplified Chinese).** Defaults to Chinese
    when the browser prefers it. Besides the app's own text, it asks Google
    Places, OpenStreetMap (`name:zh` tags) and the address lookup for
    Chinese names where they exist, and loads the Google Map with Chinese
    labels (the map's own labels switch on the next page load). All text
    lives in `src/i18n.ts`.
- **Respin controls** — exclude the winner and spin again, or just spin fresh,
  without leaving the page.
- **Favorites** — tap ☆ to save a place, then switch the wheel to Favorites. "Add a place" saves one that isn't on
  the map; only a name is needed. Kept on the device (`src/hooks/useFavorites.ts`).
- **Share the pick** as a picture with a QR code for the app, or as text with a link (`src/utils/share.ts`).
- **Permanent blacklist** — tap 🚫 next to any place to remove it from the
  wheel for good; it's remembered in the browser, so it stays excluded on
  future visits too. Blacklisted places that are still in range show in a
  collapsed "Not included in this spin" list, one tap away from being added
  back.
- **Graceful fallbacks** — if location access is denied, or live map data
  can't be reached, the app falls back to your last known location and/or
  demo restaurants so it's still usable to try out.

## Getting started

```bash
npm install
npm run dev
```

Open the printed local URL in a browser. Geolocation requires either
`localhost` or HTTPS, and the browser will prompt for location permission.

```bash
npm run build   # production build
npm run lint    # oxlint
```

## Deployment

Deployed on [Cloudflare Pages](https://pages.cloudflare.com/) via its Git
integration. The app itself is a static site; the server-side pieces are two
[Pages Functions](https://developers.cloudflare.com/pages/functions/) -
`functions/api/overpass.ts` (proxies Overpass queries) and
`functions/api/places.ts` (proxies Google Places, see below) - which
Cloudflare detects and deploys automatically, no extra build config needed.

1. In the Cloudflare dashboard, go to **Workers & Pages → Create → Pages →
   Connect to Git**, authorize GitHub, and pick this repo.
2. Framework preset: **Vite** (or manually set build command `npm run build`
   and build output directory `dist`).
3. Production branch: `claude/restaurant-roulette-app-4ydckv`.

Cloudflare then builds and deploys automatically on every push, at a
`*.pages.dev` URL (custom domains can be attached afterward).

### Optional: enabling Google Places

Without this, the app works fully on the free OSM-based chain. To turn on
the higher-quality Google Places tier:

1. In [Google Cloud Console](https://console.cloud.google.com/), create or
   pick a project, then enable **Places API (New)**.
2. Google requires a billing account attached even to use the free monthly
   credit - light personal use should stay within it, but usage-based
   billing applies beyond whatever Google currently offers for free.
3. Under **APIs & Services → Credentials**, create an API key, then restrict
   it to **Places API (New)** only (no IP/referrer restriction, since
   Cloudflare Workers don't have a fixed outbound IP).
4. In the Cloudflare Pages project, go to **Settings → Environment
   variables**, add `GOOGLE_PLACES_API_KEY` as a **Secret** for the
   Production environment, and paste the key in.
5. Redeploy (or just push a commit) so the Function picks it up.

The key never reaches the browser - `functions/api/places.ts` is the only
thing that ever sees it.

### Optional: enabling the Google Map

The interactive map uses the **Maps JavaScript API** from the browser, so it
needs its own *browser* key. This key is public by design (it ships in the
page), so lock it down by referrer. Don't reuse the Places key above.

1. In the same Google Cloud project, enable **Maps JavaScript API**.
2. Under **APIs & Services → Credentials**, create a second API key and set:
   - **Application restrictions → Websites**, adding your site, e.g.
     `https://<your-project>.pages.dev/*`, any custom domain, and
     `http://localhost:5173/*` for local dev.
   - **API restrictions → Maps JavaScript API** only.
3. (Recommended) Under **Google Maps Platform → Map management**, create a
   **Map ID** (type *JavaScript*, *Vector*). Without one the app uses
   Google's `DEMO_MAP_ID`, which works but is meant for testing.
4. In the Cloudflare Pages project, under **Settings → Environment
   variables**, add for Production (and Preview if you want it there):
   - `VITE_GOOGLE_MAPS_API_KEY` = the browser key
   - `VITE_GOOGLE_MAPS_MAP_ID` = your Map ID (optional)

   These are read at **build time** by Vite, so redeploy afterwards.
5. For local dev, put the same two lines in a `.env.local` file (git-ignored)
   and restart `npm run dev`.

If the key is wrong or the referrer isn't allowed, the map shows a short
error instead of breaking the rest of the app.

## iPhone app

`ios/` is NomSpin, a [Capacitor](https://capacitorjs.com) app (bundle ID `com.where2eat.roulette`). The web app is bundled
inside it; only the `/api` calls go to the live site (`src/api/backend.ts`).

```bash
npm run build && npx cap sync ios   # then archive ios/App/App.xcodeproj
```

- `.env.local` must hold the two `VITE_GOOGLE_MAPS_*` values at build time, or the app has no map. The browser key
  must also allow the referrer `capacitor://localhost`; if it doesn't, the app simply leaves the map out.
- `store/` holds the App Store listing and screenshots. `node store/fill-appstore.mjs` puts them into App Store
  Connect (it never submits for review).

## How it works

1. `useGeolocation` asks the browser for your current coordinates.
2. `fetchNearbyPlaces` (in `api/places.ts`) tries Google Places first via
   `functions/api/places.ts` (only if `GOOGLE_PLACES_API_KEY` is
   configured - otherwise skipped instantly, not an error). Then Overpass
   (queries three mirrors in parallel for OSM nodes/ways tagged
   `amenity=restaurant|fast_food|cafe|bar|pub|food_court` within the
   configured radius). If every mirror is unreachable directly, it retries
   the same query through `functions/api/overpass.ts` - a same-origin proxy
   that forwards the request from Cloudflare's network. If that also fails,
   it falls back to a single Nominatim search. If that also comes up empty,
   the caller falls back to demo data.
3. `mergeFoodCourtStalls` collapses individual food court stalls (OSM often
   maps each one as its own `fast_food`/`restaurant` node) into a single
   entry for the food court itself, labeled with how many stalls it has -
   otherwise one food court could flood the wheel with what's really the
   same destination.
4. The list (capped to the 16 closest, for a legible wheel) feeds the
   `RouletteWheel`, which spins to a uniformly random winner.
5. If a Maps key is configured, `PlacesMap` plots the wheel's places on a
   Google Map, with numbered pins that match the wheel.
6. The winner is shown with a link to open it in Google Maps (the exact
   Google listing when the data came from Google Places).

## Known limitations & ideas for later

- **Budget filtering isn't real yet.** OpenStreetMap's price-level data is
  too sparse to filter on reliably, so budget is currently just displayed
  alongside results. Google Places does return a real `priceLevel` when that
  tier is configured - `functions/api/places.ts` doesn't request or pass it
  through yet, so wiring that up would be the natural way to make this a
  real filter.
- **Group size** is informational only, for the same reason — there's no
  reliable "good for groups of N" signal in OSM data.
- Other ideas worth adding: a shared "vote" mode so a group can veto results
  together, opening hours awareness (skip places that are closed right now),
  and a PWA manifest so it installs like an app on phones.
