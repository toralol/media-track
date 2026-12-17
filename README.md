# MEDIA/TRACK

A minimalist, monochrome, terminal-inspired tracker for movies, TV, anime and games. Static site — no build step, no API keys baked in. The shared list lives in `data.json` in this repo; every instance reads it, and browsers with a GitHub token can write to it.

## Layout

```
MEDIA/TRACK                                  v0.2 / LOCAL / 14:32
┌──────────────┬──────────────────────────────────────────────┐
│ LIBRARY      │ > search movies...                  WIKIPEDIA│
│ > MOVIES  03 │ ┌──────────────────────────────────────────┐ │
│   TV      12 │ │    STATUS  MOVIES            YEAR  SRC    │ │
│   ANIME   08 │ │ [img] [ ] Arrival                    WIKI  │ │
│   GAMES   05 │ │ [img] [~] Interstellar                WIKI  │ │
│              │ │ [img] [x] Blade Runner                WIKI  │ │
│ OVERVIEW     │ └──────────────────────────────────────────┘ │
│ entries  28  │                                              │
│ [ ] to-watch │                                              │
│ [~] progress │                                              │
│ [x] finished │                                              │
│ DATA         │                                              │
│ [ export ]   │                                              │
│ [ import ]   │                                              │
│ [ clear all ]│                                              │
└──────────────┴──────────────────────────────────────────────┘
 MOVIES  03 total · 01 watch · 01 progress · 01 done      [?] help
```

There are four tabs (movie / tv / anime / game). Searching calls a public database and adds a result to that tab. The top search result is shown as a larger card with its poster, year and description so it's easy to confirm before adding.

Lists are grouped into collapsible **TO-WATCH / WATCHING / DONE** sections (click a header to hide it). Games add a **CONCURRENT** section for games currently being played: each game has a player — Roxy, Nao or Together — and a concurrent toggle (the small tag in the list or the button in Details). Lists can be shown as rows or as a poster grid (`g` or the `[ grid ]` toggle). Each entry's status cycles through `to-watch → in-progress → finished`.

Clicking an entry opens a **details infobox** with poster, description, source link and fetched cast/staff (TVMaze for TV, AniList for anime). The highest-quality source is always the default. The `POSTER` row in Details is a dropdown grouped by source (AniList, MAL, TVMaze, Wikimedia, Custom), so multiple posters from the same source sit together under one heading. Alternative sources are pulled from MAL (anime), TVMaze's poster gallery (TV) and Wikimedia file search (all four types), and you can add any custom image URL. It also holds separate 1–10 scores and notes for Nao and Roxy, plus a manual overall score. If the manual score is left empty, the list shows the mean of the two individual scores.

## Data sources (all keyless, CORS-enabled)

| Tab | API |
| --- | --- |
| Movies | [Wikipedia API](https://www.mediawiki.org/wiki/API:Main_page) + [Wikidata](https://www.wikidata.org/w/api.php) — `... films` category filter, posters (`pilicense=any`), intro text, and release years from P577 |
| TV | [TVMaze](https://www.tvmaze.com/api) |
| Anime | [AniList GraphQL](https://docs.anilist.co/) (falls back to [Jikan v4](https://jikan.moe/)) |
| Games | Wikipedia + Wikidata — filtered to `... video games` categories, with cover art, intro text and release years |

Every search result carries a `description` field (intro/synopsis/summary where the source provides one), used by the enlarged top-result card and available for later features.

If a search is unavailable (rate limit / offline / CORS issue), the app still lets you add the typed title manually. Titles can also be clicked through to their source where a URL is available.

## Keys

```
/          focus search
enter      add the highlighted result
esc        close search or help
j / k      move selection (arrow keys work too)
space      cycle status
1 2 3      set status directly
d          remove entry
[ ]        previous / next tab
enter      open details for the selected entry
g          toggle list / grid view
s          cycle sort: added / title / score / year (shift reverses)
+ / -      raise / lower score on selected entry
0          clear score
?          toggle help
```

Clicking a status token cycles it; clicking a row selects it; `x` removes it. The sidebar's DATA section exports/imports a JSON backup and clears the library.

## Shared list (sync)

`data.json` is the source of truth. Every open instance reads it on load and refreshes every 15 seconds (also when you return to the tab). Edits are saved locally immediately; with a token saved they are committed to `data.json` automatically (debounced ~1s).

To enable writing:

1. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
2. Generate a token scoped to `toralol/media-track` with **Contents: read and write**.
3. Paste it into the **SYNC** panel and press `save`.

The token is kept only in that browser's localStorage — it is never written into the site's source or into `data.json`. Clear the field and press `save` to remove it. Without a token the app still works, but edits stay local and the status reads `LOCAL ONLY`.

## Run locally

Because `fetch` needs a web origin, serve the folder rather than opening `index.html` directly:

```sh
python -m http.server 8000
# or: npx serve .
```

Then open <http://localhost:8000>.

## Deploy to GitHub Pages

1. Push `index.html`, `styles.css` and `app.js` to the `main` branch of a repository.
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source: Deploy from a branch**, then choose **main / (root)** and save.
4. Wait a minute, then visit `https://<username>.github.io/<repo>/`.

No build command, no dependencies, no secrets. To update, just push changes.

## Notes / possible extensions

- Game search uses Wikipedia's video-game categories, so obscure or very new titles may need the manual option.
- Swap Wikipedia for TMDB or OMDb if you want richer movie metadata (requires storing an API key client-side, which is public — fine for a personal prototype, not for secrets).
- Swap the Wikipedia sources for RAWG/IGDB (key-based) if you want richer scores and metadata later.
- Concurrent edits are safe: each writer merges its local changes onto the latest committed file (three-way merge against the last synced snapshot), and a GitHub 409 triggers an automatic re-read/re-merge/retry. Same-item edits go to the most recent writer.
- Export/import remains available for backups and for moving the list between accounts.
