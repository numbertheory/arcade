# Arcade

Minimal, self-hosted browser game arcade for a homelab network. Built with Go's standard library `net/http.ServeMux` (with embedded templates and static assets) so there are zero external dependencies, no external links, and it compiles into a small Docker image.

## Quick start (Docker Compose)

```sh
docker compose up -d --build
```

Then open `http://localhost:3000` (or `http://<your-host-ip>:3000` from other devices on your network).

To run on a different host port:

```sh
ARCADE_PORT=8080 docker compose up -d --build
```

## Local development

```sh
go run .
```

Run tests:

```sh
go test -v ./...
```

## Adding a new game

1. Add an entry to `defaultGames()` in [server.go](server.go) (`Slug`, `Name`, `Description`, `Status`). That automatically adds it to the landing page and gives it a stub page at `/games/<slug>`.
2. When you're ready to build the game itself, register a more specific route on `mux` in `newServer` (for example `GET /games/checkers` or `GET /games/checkers/` for a sub-app with its own assets/API). Go's `ServeMux` will automatically route that path to your handler instead of the stub handler.

## Endpoints

- `GET /` — Landing page listing all games
- `GET /games/2048` — Playable 2048 game (classic sliding tile puzzle with touch/keyboard controls, auto-save, and local best score)
- `GET /games/checkers` — Playable Checkers game (Red or Black vs. CPU, forced jumps, multi-jumps, and local record)
- `GET /games/four-across` — Playable Four Across game (Red or Yellow vs. CPU, bitboard AI, and local record)
- `GET /games/human-or-robot` — Playable Human or Robot! logic deduction game (PostgreSQL-backed puzzles, no-guessing solver, Inspect/Hint/Tags)
- `GET /games/five-to-die` — Playable Five-to-Die game (You vs. CPU with exact-probability strategy, auto-save, and local best score)
- `GET /games/minesweeper` — Playable Minesweeper game (preset & custom sizes, first-click safety, flag/chord controls, and local best times)
- `GET /games/sea-battle` — Playable Sea Battle game (fleet placement vs. hunt-and-target probability CPU, and local record)
- `GET /games/{slug}` — Game stub page for unimplemented games
- `GET /static/*` — Embedded CSS and JS assets
- `GET /healthz` — Health check endpoint returning `200 ok`

## Generating Human or Robot! puzzles

`compose.yaml` starts a PostgreSQL container (`db`) and configures `DATABASE_URL` automatically. To generate and submit a new validated puzzle using Anti-Gravity:

```sh
./scripts/generate-hor-puzzle.sh medium http://localhost:3000      # 1 puzzle (default)
./scripts/generate-hor-puzzle.sh medium http://localhost:3000 5    # 5 puzzles, one at a time
```

Or print the prompt / submit a saved JSON blob directly:

```sh
./scripts/generate-hor-puzzle.sh --print-prompt hard
./scripts/generate-hor-puzzle.sh --submit puzzle.json http://localhost:3000
```

The API validates alphabetical distinct-initial names, allowed jobs/emojis, truth of every clue, and exact logical solvability from `starting_cell` across all `2^20` assignments before storing in PostgreSQL.
