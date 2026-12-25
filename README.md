# NetherStar Games

Multi-store library viewer, price tracker, and freebie tracker. It runs as a Cloudflare Worker with static files, and the same page is served from GitHub Pages at `https://luxwalls.github.io/netherstargames/`.

## What it does

- **Library** — connect Epic Games, Steam, and GOG. Each store is loaded with its own official sign-in or API key. Cards show OG (normal retail) price, current price, discount, and the store. Filter by store, base games, deluxe editions, add-ons / DLC, or on-sale items. Search and sort titles.
- **Freebies Vault** — live PC giveaways from Epic Games Store, Steam, GOG, itch.io and more. Filter by store and by type (base games, deluxe editions, add-ons / DLC, early access). Sorted by end time, newest, or worth. Data from the GamerPower public API, with attribution.
- **Theme + sound** — black and white premium theme with shiny glowing headings, white-on-black contrast, white card hover glow, count-up stats, and Web Audio sound effects (no audio files). The sound switch is in the top bar.
- **Speed** — no blur filters, no backdrop blur, no blend modes. Cards are built once and only their price box changes when a price arrives. Search is debounced. The background is static.

## Files

- Site page: `index.html`, `style.css`, `app.js`, `prices.js`, `freebies.js`, `sfx.js`.
- `worker.js`: the API. Routes:
  - `GET /api/login-url`: Epic's official login URL.
  - `POST /api/login`: swaps the one-time Epic code for an access token and returns it to the browser.
  - `GET /api/library`: Epic library records using the token from the `Authorization` header.
  - `POST /api/catalog`: Epic titles and details for up to 15 namespace groups.
  - `POST /api/steam/library`: body `{ key, steamId }`. Uses the user's own Steam Web API key to resolve the profile and list owned games.
  - `GET /api/gog-login-url`: GOG's official login URL.
  - `POST /api/gog/login`: swaps the one-time GOG code (copied from the redirect link) for an access token.
  - `GET /api/gog/library`: lists owned GOG product IDs, then fetches titles, images, and types in batches of 50.
- The Worker is stateless. Tokens and keys live only in the browser tab's memory and are sent on each request. Nothing is saved in cookies, storage, or a database.
- On the GitHub Pages address, `app.js` sends `/api/*` calls to the hosted Worker. Cross-origin API calls are allowed only from `https://luxwalls.github.io` and from the Worker's own origin. Other origins get 403.
- Store prices are fetched by the browser directly from CheapShark (`prices.js`). Prices are in US dollars. Each platform prefers its own store's price (Epic, Steam, or GOG) when CheapShark tracks it, otherwise the lowest tracked price.
- Freebie listings are fetched by the browser directly from GamerPower (`freebies.js`). The list is cached in memory for 5 minutes.

## Safety

- You type passwords only on each store's own website (epicgames.com, gog.com). Steam uses your own API key, entered in the browser.
- The tool never sees, asks for, or stores your password.
- The Epic client ID and secret in `worker.js` are the launcher's public values (the same ones Legendary uses). The GOG client ID and secret are the public GOG Galaxy values (the same ones Heroic, Minigalaxy and gogdl use). They are not user secrets.
- API calls from other website origins are refused (403).
- Reloading or closing the page signs you out.

## Limits

- Steam: your profile's Game details must be public, and you need a free Steam Web API key (https://steamcommunity.com/dev/apikey). Steam does not list DLC as owned items, so DLC stays hidden for Steam.
- GOG: after login, copy the full link from the browser (it contains `code=`). If GOG shows the Galaxy app page, the code runs out quickly. Sign in again to get a new one. Very large libraries stop at 2000 items.
- Prices come from the free CheapShark API. Some titles have no price match. If CheapShark rate limits your browser, press Refresh after a minute.
- CheapShark matching is strict: exact title, or the same title with an edition word added. Other matches are rejected and show "No store price found".
- Epic and GOG library calls use unofficial store endpoints. Stores can change them without notice.
- Freebie offers can end or change on the store's side. Always check the store page before you claim. This tool needs internet.
- The tool needs internet, so it does not work offline.
