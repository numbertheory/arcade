package main

import (
	"bytes"
	"embed"
	"html/template"
	"io/fs"
	"log"
	"net/http"
)

//go:embed templates/*.html static/*
var content embed.FS

// Game describes a single-page browser game hosted on the arcade.
type Game struct {
	Slug        string
	Name        string
	Description string
	Status      string
}

func defaultGames() []Game {
	return []Game{
		{
			Slug:        "2048",
			Name:        "2048",
			Description: "Slide and merge tiles to reach 2048.",
			Status:      "Playable",
		},
		{
			Slug:        "checkers",
			Name:        "Checkers",
			Description: "Play classic American checkers against the CPU.",
			Status:      "Playable",
		},
		{
			Slug:        "four-across",
			Name:        "Four Across",
			Description: "Drop discs and line up four in a row against the CPU.",
			Status:      "Playable",
		},
		{
			Slug:        "human-or-robot",
			Name:        "Human or Robot!",
			Description: "Deduce who is human and who is a robot from logic clues.",
			Status:      "Playable",
		},
		{
			Slug:        "five-to-die",
			Name:        "Five-to-Die",
			Description: "Roll five dice to fill the scorecard.",
			Status:      "Playable",
		},
		{
			Slug:        "minesweeper",
			Name:        "Minesweeper",
			Description: "Clear the grid and flag every hidden mine.",
			Status:      "Playable",
		},
		{
			Slug:        "sea-battle",
			Name:        "Sea Battle",
			Description: "Place your fleet and sink the enemy ships.",
			Status:      "Playable",
		},
	}
}

type pageData struct {
	Title string
	Games []Game
	Game  Game
}

func newServer(games []Game) http.Handler {
	return newServerWithStore(games, nil)
}

func newServerWithStore(games []Game, horStore HorPuzzleStore) http.Handler {
	indexTmpl := template.Must(template.ParseFS(content, "templates/layout.html", "templates/index.html"))
	gameTmpl := template.Must(template.ParseFS(content, "templates/layout.html", "templates/game.html"))
	fiveToDieTmpl := template.Must(template.ParseFS(content, "templates/layout.html", "templates/five-to-die.html"))
	checkersTmpl := template.Must(template.ParseFS(content, "templates/layout.html", "templates/checkers.html"))
	fourAcrossTmpl := template.Must(template.ParseFS(content, "templates/layout.html", "templates/four-across.html"))
	game2048Tmpl := template.Must(template.ParseFS(content, "templates/layout.html", "templates/2048.html"))
	minesweeperTmpl := template.Must(template.ParseFS(content, "templates/layout.html", "templates/minesweeper.html"))
	seaBattleTmpl := template.Must(template.ParseFS(content, "templates/layout.html", "templates/sea-battle.html"))
	humanOrRobotTmpl := template.Must(template.ParseFS(content, "templates/layout.html", "templates/human-or-robot.html"))

	gamesCopy := append([]Game(nil), games...)
	gameBySlug := make(map[string]Game, len(gamesCopy))
	for _, g := range gamesCopy {
		gameBySlug[g.Slug] = g
	}

	staticFS, err := fs.Sub(content, "static")
	if err != nil {
		log.Fatalf("failed to load embedded static assets: %v", err)
	}

	mux := http.NewServeMux()

	mux.Handle("GET /static/", http.StripPrefix("/static/", http.FileServerFS(staticFS)))

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok\n"))
	})

	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		renderTemplate(w, indexTmpl, pageData{
			Title: "Arcade",
			Games: gamesCopy,
		})
	})

	// Implemented games take precedence over the generic /games/{slug} stub route.
	mux.HandleFunc("GET /games/2048", func(w http.ResponseWriter, r *http.Request) {
		game, ok := gameBySlug["2048"]
		if !ok {
			http.NotFound(w, r)
			return
		}
		renderTemplate(w, game2048Tmpl, pageData{
			Title: game.Name + " — Arcade",
			Game:  game,
		})
	})

	mux.HandleFunc("GET /games/checkers", func(w http.ResponseWriter, r *http.Request) {
		game, ok := gameBySlug["checkers"]
		if !ok {
			http.NotFound(w, r)
			return
		}
		renderTemplate(w, checkersTmpl, pageData{
			Title: game.Name + " — Arcade",
			Game:  game,
		})
	})

	mux.HandleFunc("GET /games/four-across", func(w http.ResponseWriter, r *http.Request) {
		game, ok := gameBySlug["four-across"]
		if !ok {
			http.NotFound(w, r)
			return
		}
		renderTemplate(w, fourAcrossTmpl, pageData{
			Title: game.Name + " — Arcade",
			Game:  game,
		})
	})

	mux.HandleFunc("GET /games/five-to-die", func(w http.ResponseWriter, r *http.Request) {
		game, ok := gameBySlug["five-to-die"]
		if !ok {
			http.NotFound(w, r)
			return
		}
		renderTemplate(w, fiveToDieTmpl, pageData{
			Title: game.Name + " — Arcade",
			Game:  game,
		})
	})

	mux.HandleFunc("GET /games/minesweeper", func(w http.ResponseWriter, r *http.Request) {
		game, ok := gameBySlug["minesweeper"]
		if !ok {
			http.NotFound(w, r)
			return
		}
		renderTemplate(w, minesweeperTmpl, pageData{
			Title: game.Name + " — Arcade",
			Game:  game,
		})
	})

	mux.HandleFunc("GET /games/sea-battle", func(w http.ResponseWriter, r *http.Request) {
		game, ok := gameBySlug["sea-battle"]
		if !ok {
			http.NotFound(w, r)
			return
		}
		renderTemplate(w, seaBattleTmpl, pageData{
			Title: game.Name + " — Arcade",
			Game:  game,
		})
	})

	mux.HandleFunc("GET /games/human-or-robot", func(w http.ResponseWriter, r *http.Request) {
		game, ok := gameBySlug["human-or-robot"]
		if !ok {
			http.NotFound(w, r)
			return
		}
		renderTemplate(w, humanOrRobotTmpl, pageData{
			Title: game.Name + " — Arcade",
			Game:  game,
		})
	})

	registerHorRoutes(mux, horStore)

	// Game stub pages. When a game is implemented with custom routes or its own
	// single-page app handler, register a more specific pattern on mux
	// (e.g. "GET /games/checkers") and ServeMux will route it directly there.
	mux.HandleFunc("GET /games/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := r.PathValue("slug")
		game, ok := gameBySlug[slug]
		if !ok {
			http.NotFound(w, r)
			return
		}
		renderTemplate(w, gameTmpl, pageData{
			Title: game.Name + " — Arcade",
			Game:  game,
		})
	})

	return securityHeaders(mux)
}

func renderTemplate(w http.ResponseWriter, tmpl *template.Template, data pageData) {
	var buf bytes.Buffer
	if err := tmpl.ExecuteTemplate(&buf, "layout", data); err != nil {
		log.Printf("template render error: %v", err)
		http.Error(w, "internal server error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = buf.WriteTo(w)
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "SAMEORIGIN")
		next.ServeHTTP(w, r)
	})
}
