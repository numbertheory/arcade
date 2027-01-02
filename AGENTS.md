# AGENTS.md

Context and conventions for working on this repository.

## Overview

Arcade is a minimal, self-hosted browser game hub for a homelab network. Computers and phones on the local network connect to browse and play self-contained single-page web games.

Current games: **2048** (`/games/2048`, playable), **Checkers** (`/games/checkers`, playable), **Four Across** (`/games/four-across`, playable), **Five-to-Die** (`/games/five-to-die`, playable), **Human or Robot!** (`/games/human-or-robot`, playable, requires PostgreSQL), **Minesweeper** (`/games/minesweeper`, playable), and **Sea Battle** (`/games/sea-battle`, playable).

## Constraints & Principles

- **No external dependencies at runtime:** Never add external links, CDNs, Google Fonts, analytics, remote images, or download links in HTML, CSS, or JS. Inline SVGs or local embedded assets only.
- **Minimal Go stack:** Uses Go 1.27 standard library (`net/http.ServeMux`, `html/template`, `embed`). Avoid adding third-party Go packages unless a real need arises that stdlib cannot cover cleanly.
- **Minimal UI:** Keep pages uncluttered and self-explanatory.
- **Mobile-friendly:** All pages and games must work on narrow touch viewports (include the viewport meta tag and touch-friendly controls).
- **Light & dark mode:** Respect `prefers-color-scheme` by default and support the header theme toggle (`data-theme` on `<html>`, persisted in `localStorage` under `arcade-theme`).

## Architecture & Key Files

- `go.mod` — Module `arcade`, Go 1.27, single direct dependency (`github.com/jackc/pgx/v5/stdlib` for PostgreSQL).
- `main.go` — HTTP server entrypoint with graceful shutdown (`SIGINT`/`SIGTERM`), timeouts, `PORT` (default `3000`), and optional `DATABASE_URL` PostgreSQL connection for Human or Robot!.
- `hor_solver.go` / `hor_store.go` / `hor_http.go` — Human or Robot! clue AST compiler, exact `2^20` validator & deduction solver, PostgreSQL/in-memory stores, and JSON API (`PUT /api/games/human-or-robot/puzzles`, `GET .../random`, `POST .../{id}/check`, `POST .../{id}/hint`, `GET .../glossary`).
- `scripts/generate-hor-puzzle.sh` & `docs/human-or-robot-prompt.md` — Anti-Gravity puzzle generation prompt and `curl` submission script.
- `server.go` — `Game` registry (`defaultGames()`), `newServer(games []Game)` router setup, template rendering, security headers middleware, and `//go:embed templates/*.html static/*`.
- `server_test.go` — HTTP handler tests using `httptest` (includes `assertNoExternalLinks`, 404/405 checks, static assets, `/healthz`, empty state).
- `templates/` — `layout.html` (base shell, inline pre-paint theme script, header + toggle, optional `head` block), `index.html` (game list), `game.html` (stub page), `2048.html` (2048 game UI), `checkers.html` (Checkers game UI), `four-across.html` (Four Across game UI), `five-to-die.html` (Five-to-Die game UI), `minesweeper.html` (Minesweeper game UI), `sea-battle.html` (Sea Battle game UI).
- `static/` — `style.css` (CSS custom properties for light/dark themes, responsive grid), `theme.js` (theme toggle behavior), `2048.css` / `2048.js` (classic tan 2048 palette, swipe/keyboard controls, tile animations, and `localStorage` persistence), `checkers.css` / `checkers.js` (Checkers tabletop palette, forced/chain jumps, board flipping, strong alpha-beta CPU, and `localStorage` persistence), `four-across.css` / `four-across.js` (Four Across tabletop palette, drop animation, strong bitboard alpha-beta CPU, and `localStorage` persistence), `five-to-die.css` / `five-to-die.js` (Five-to-Die tabletop palette, rules, dice field animation, two-player scorecard vs. expectimax CPU, and `localStorage` persistence), `minesweeper.css` / `minesweeper.js` (modern slate/teal Minesweeper, preset & custom sizes, first-click safety, chord/flag controls, and local best times), `sea-battle.css` / `sea-battle.js` (nautical chart-table Sea Battle, manual/random fleet placement, hunt-and-target probability CPU, and local record).
- `Dockerfile` — Multi-stage build (`golang:1.27-alpine` → `alpine:3.21`), non-root `arcade` user, `PORT=3000`, `HEALTHCHECK` against `/healthz`.
- `compose.yaml` — Docker Compose config exposing `${ARCADE_PORT:-3000}:3000` with `PORT=3000`.
- `README.md` — User-facing quick start and overview.

## Routes

- `GET /{$}` — Landing page listing all games from `defaultGames()`. (The `{$}` exact match ensures unknown root paths return 404.)
- `GET /games/2048` — Playable 2048 single-page game.
- `GET /games/checkers` — Playable Checkers single-page game.
- `GET /games/four-across` — Playable Four Across single-page game.
- `GET /games/human-or-robot` — Playable Human or Robot! single-page game (backed by PostgreSQL API under `/api/games/human-or-robot/`).
- `GET /games/five-to-die` — Playable Five-to-Die single-page game.
- `GET /games/minesweeper` — Playable Minesweeper single-page game.
- `GET /games/sea-battle` — Playable Sea Battle single-page game.
- `GET /games/{slug}` — Stub page for unimplemented games registered in `defaultGames()`; 404 for unknown slugs.
- `GET /static/` — Embedded static assets served via `http.FileServerFS`.
- `GET /healthz` — Returns `200 OK` with `ok\n` (used by Docker healthcheck).

## Adding or Implementing a Game

1. **Register in the game list:** Add a `Game{Slug, Name, Description, Status}` entry to `defaultGames()` in `server.go`. This adds it to the landing page and gives it a stub page at `/games/<slug>`.
2. **Implement the game:** Register a more specific route on `mux` in `newServer` (for example `GET /games/checkers` or `GET /games/checkers/` for a sub-app with its own assets/API). Go's `ServeMux` automatically prefers the more specific pattern over `GET /games/{slug}`.
3. **Keep assets embedded:** Put any new templates/static files under `templates/` or `static/` (or add a `//go:embed` directive) so the compiled binary and Docker image remain self-contained.
4. **Update status & tests:** Update the game's `Status` once playable, keep using the shared theme variables/toggle (or an equivalent compatible scheme), and add handler tests in `server_test.go`.

## Conventions

- All responses pass through `securityHeaders` (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: SAMEORIGIN`).
- Theme initialization happens synchronously in `<head>` in `templates/layout.html` to prevent a flash of the wrong theme. Keep icon visibility driven by CSS (`data-theme` + `prefers-color-scheme`) rather than JS.
- Default port is **3000** (`PORT` inside the container / Go app, `ARCADE_PORT` on the host in `compose.yaml`).
- Keep `README.md` and `AGENTS.md` updated when ports, routes, or workflow commands change.

## Verification Commands

```sh
# Static checks & tests
go vet ./... && go test -race -v ./...

# Validate Docker Compose config
docker compose config

# Build and run with Docker Compose (default port 3000)
docker compose up -d --build
```
