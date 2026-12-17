# MEDIA/TRACK

A minimalist, monochrome, terminal-inspired tracker for movies, TV, anime and games. Static site — no backend, no build step, no API keys, no account. Your list is saved in the browser's local storage.

## Layout

```
MEDIA/TRACK                                  v0.1 / LOCAL / 14:32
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

There are four tabs (movie / tv / anime / game). Searching calls a public database and adds a result to that tab. Each entry's status cycles through `to-watch → in-progress → finished`.

## Data sources (all keyless, CORS-enabled)

| Tab | API |
| --- | --- |
| Movies | [Wikipedia API](https://www.mediawiki.org/wiki/API:Main_page) (`pageimages`, with `pilicense=any` for poster art) |
| TV | [TVMaze](https://www.tvmaze.com/api) |
| Anime | [AniList GraphQL](https://docs.anilist.co/) (falls back to [Jikan v4](https://jikan.moe/)) |
| Games | [CheapShark](https://www.cheapshark.com/api/1.0) |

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
?          toggle help
```

Clicking a status token cycles it; clicking a row selects it; `x` removes it. The sidebar's DATA section exports/imports a JSON backup and clears the library.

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

- CheapShark is a deals database, so games that are not currently discounted may not appear in search; the manual option covers those.
- Swap Wikipedia for TMDB or OMDb if you want richer movie metadata (requires storing an API key client-side, which is public — fine for a personal prototype, not for secrets).
- Swap CheapShark for RAWG/IGDB for deeper game metadata (also key-based).
- Cloud sync would need a small backend; export/import is the lightweight substitute.
