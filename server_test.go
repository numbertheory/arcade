package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func assertNoExternalLinks(t *testing.T, body string) {
	t.Helper()
	for _, needle := range []string{"http://", "https://"} {
		if strings.Contains(body, needle) {
			t.Errorf("expected no external URL (%q) in response body", needle)
		}
	}
}

func TestLandingPage(t *testing.T) {
	h := newServer(defaultGames())
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET / status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("Content-Type = %q, want text/html prefix", ct)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
	if got := rec.Header().Get("Referrer-Policy"); got != "no-referrer" {
		t.Errorf("Referrer-Policy = %q, want no-referrer", got)
	}

	body := rec.Body.String()
	for _, g := range defaultGames() {
		if !strings.Contains(body, g.Name) {
			t.Errorf("landing page missing game name %q", g.Name)
		}
		wantHref := `href="/games/` + g.Slug + `"`
		if !strings.Contains(body, wantHref) {
			t.Errorf("landing page missing link %s", wantHref)
		}
	}

	for _, want := range []string{
		`name="viewport"`,
		`id="theme-toggle"`,
		`/static/style.css`,
		`/static/theme.js`,
		`game-status-playable`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("landing page missing %q", want)
		}
	}

	assertNoExternalLinks(t, body)
}

func TestGameStubPages(t *testing.T) {
	h := newServer(defaultGames())

	for _, g := range defaultGames() {
		if g.Status == "Playable" {
			continue
		}
		t.Run(g.Slug, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/games/"+g.Slug, nil)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("GET /games/%s status = %d, want %d", g.Slug, rec.Code, http.StatusOK)
			}
			body := rec.Body.String()
			if !strings.Contains(body, g.Name) {
				t.Errorf("stub page missing game name %q", g.Name)
			}
			if !strings.Contains(body, g.Description) {
				t.Errorf("stub page missing game description %q", g.Description)
			}
			if !strings.Contains(body, `href="/"`) {
				t.Errorf("stub page missing back link to /")
			}
			if !strings.Contains(body, `id="theme-toggle"`) {
				t.Errorf("stub page missing theme toggle")
			}
			if !strings.Contains(body, "hasn't been built yet") && !strings.Contains(body, "hasn&#39;t been built yet") {
				t.Errorf("stub page missing placeholder notice")
			}
			assertNoExternalLinks(t, body)
		})
	}
}

func Test2048Page(t *testing.T) {
	h := newServer(defaultGames())
	req := httptest.NewRequest(http.MethodGet, "/games/2048", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /games/2048 status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("Content-Type = %q, want text/html prefix", ct)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}

	body := rec.Body.String()
	for _, want := range []string{
		`2048`,
		`href="/"`,
		`name="viewport"`,
		`id="theme-toggle"`,
		`/static/2048.css`,
		`/static/2048.js`,
		`id="g2048-board"`,
		`id="g2048-tiles"`,
		`id="g2048-score"`,
		`id="g2048-best"`,
		`id="g2048-new-game"`,
		`id="g2048-rules-btn"`,
		`id="g2048-rules-modal"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("2048 page missing %q", want)
		}
	}

	if strings.Contains(body, "hasn't been built yet") || strings.Contains(body, "hasn&#39;t been built yet") {
		t.Errorf("2048 page should not render stub placeholder text")
	}

	assertNoExternalLinks(t, body)
}

func TestCheckersPage(t *testing.T) {
	h := newServer(defaultGames())
	req := httptest.NewRequest(http.MethodGet, "/games/checkers", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /games/checkers status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("Content-Type = %q, want text/html prefix", ct)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}

	body := rec.Body.String()
	for _, want := range []string{
		`Checkers`,
		`href="/"`,
		`name="viewport"`,
		`id="theme-toggle"`,
		`/static/checkers.css`,
		`/static/checkers.js`,
		`id="chk-board"`,
		`id="chk-side-black"`,
		`id="chk-side-red"`,
		`id="chk-new-game"`,
		`id="chk-status"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("checkers page missing %q", want)
		}
	}

	if strings.Contains(body, "hasn't been built yet") || strings.Contains(body, "hasn&#39;t been built yet") {
		t.Errorf("checkers page should not render stub placeholder text")
	}

	assertNoExternalLinks(t, body)
}

func TestFourAcrossPage(t *testing.T) {
	h := newServer(defaultGames())
	req := httptest.NewRequest(http.MethodGet, "/games/four-across", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /games/four-across status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("Content-Type = %q, want text/html prefix", ct)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}

	body := rec.Body.String()
	for _, want := range []string{
		`Four Across`,
		`href="/"`,
		`name="viewport"`,
		`id="theme-toggle"`,
		`/static/four-across.css`,
		`/static/four-across.js`,
		`id="fa-board"`,
		`id="fa-side-red"`,
		`id="fa-side-yellow"`,
		`id="fa-rules-btn"`,
		`id="fa-rules-modal"`,
		`id="fa-new-game"`,
		`id="fa-status"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("four-across page missing %q", want)
		}
	}

	if strings.Contains(body, "hasn't been built yet") || strings.Contains(body, "hasn&#39;t been built yet") {
		t.Errorf("four-across page should not render stub placeholder text")
	}

	assertNoExternalLinks(t, body)
}

func TestMinesweeperPage(t *testing.T) {
	h := newServer(defaultGames())
	req := httptest.NewRequest(http.MethodGet, "/games/minesweeper", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /games/minesweeper status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("Content-Type = %q, want text/html prefix", ct)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}

	body := rec.Body.String()
	for _, want := range []string{
		`Minesweeper`,
		`href="/"`,
		`name="viewport"`,
		`id="theme-toggle"`,
		`/static/minesweeper.css`,
		`/static/minesweeper.js`,
		`id="ms-board"`,
		`id="ms-mines-left"`,
		`id="ms-timer"`,
		`id="ms-best"`,
		`id="ms-new-game"`,
		`id="ms-rules-btn"`,
		`id="ms-rules-modal"`,
		`id="ms-mode-dig"`,
		`id="ms-mode-flag"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("minesweeper page missing %q", want)
		}
	}

	if strings.Contains(body, "hasn't been built yet") || strings.Contains(body, "hasn&#39;t been built yet") {
		t.Errorf("minesweeper page should not render stub placeholder text")
	}

	assertNoExternalLinks(t, body)
}

func TestSeaBattlePage(t *testing.T) {
	h := newServer(defaultGames())
	req := httptest.NewRequest(http.MethodGet, "/games/sea-battle", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /games/sea-battle status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("Content-Type = %q, want text/html prefix", ct)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}

	body := rec.Body.String()
	for _, want := range []string{
		`Sea Battle`,
		`href="/"`,
		`name="viewport"`,
		`id="theme-toggle"`,
		`/static/sea-battle.css`,
		`/static/sea-battle.js`,
		`id="sb-player-board"`,
		`id="sb-enemy-board"`,
		`id="sb-dock"`,
		`id="sb-rotate"`,
		`id="sb-random"`,
		`id="sb-start"`,
		`id="sb-rules-btn"`,
		`id="sb-rules-modal"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("sea-battle page missing %q", want)
		}
	}

	if strings.Contains(body, "hasn't been built yet") || strings.Contains(body, "hasn&#39;t been built yet") {
		t.Errorf("sea-battle page should not render stub placeholder text")
	}

	assertNoExternalLinks(t, body)
}

func TestHumanOrRobotPage(t *testing.T) {
	h := newServer(defaultGames())
	req := httptest.NewRequest(http.MethodGet, "/games/human-or-robot", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /games/human-or-robot status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("Content-Type = %q, want text/html prefix", ct)
	}
	body := rec.Body.String()
	for _, want := range []string{
		`Human or Robot!`,
		`href="/"`,
		`name="viewport"`,
		`id="theme-toggle"`,
		`/static/human-or-robot.css`,
		`/static/human-or-robot.js`,
		`id="hor-grid"`,
		`id="hor-new-game"`,
		`id="hor-clear-tags"`,
		`id="hor-inspect-btn"`,
		`id="hor-hint-btn"`,
		`id="hor-rules-btn"`,
		`id="hor-rules-modal"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("human-or-robot page missing %q", want)
		}
	}
	assertNoExternalLinks(t, body)
}

func TestFiveToDiePage(t *testing.T) {
	h := newServer(defaultGames())
	req := httptest.NewRequest(http.MethodGet, "/games/five-to-die", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /games/five-to-die status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("Content-Type = %q, want text/html prefix", ct)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}

	body := rec.Body.String()
	for _, want := range []string{
		`Five-to-Die`,
		`href="/"`,
		`name="viewport"`,
		`id="theme-toggle"`,
		`/static/five-to-die.css`,
		`/static/five-to-die.js`,
		`id="ftd-dice"`,
		`id="ftd-held-divider"`,
		`id="ftd-hold-slots"`,
		`id="ftd-turn-badge"`,
		`id="ftd-col-human"`,
		`id="ftd-col-cpu"`,
		`id="ftd-roll"`,
		`id="ftd-upper-rows"`,
		`id="ftd-lower-rows"`,
		`id="ftd-grand-total-human"`,
		`id="ftd-grand-total-cpu"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("five-to-die page missing %q", want)
		}
	}

	if strings.Contains(body, "hasn't been built yet") || strings.Contains(body, "hasn&#39;t been built yet") {
		t.Errorf("five-to-die page should not render stub placeholder text")
	}

	assertNoExternalLinks(t, body)
}

func TestUnknownRoutesReturn404(t *testing.T) {
	h := newServer(defaultGames())

	for _, path := range []string{"/games/nonexistent", "/games/", "/missing"} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			if rec.Code != http.StatusNotFound {
				t.Errorf("GET %s status = %d, want %d", path, rec.Code, http.StatusNotFound)
			}
		})
	}
}

func TestMethodNotAllowed(t *testing.T) {
	h := newServer(defaultGames())

	for _, path := range []string{"/", "/games/2048", "/games/four-across", "/games/human-or-robot", "/games/checkers", "/games/five-to-die", "/games/minesweeper", "/games/sea-battle", "/healthz"} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, path, nil)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			if rec.Code != http.StatusMethodNotAllowed {
				t.Errorf("POST %s status = %d, want %d", path, rec.Code, http.StatusMethodNotAllowed)
			}
		})
	}
}

func TestStaticAssets(t *testing.T) {
	h := newServer(defaultGames())

	t.Run("style.css", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/style.css", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/css") {
			t.Errorf("Content-Type = %q, want text/css", ct)
		}
		body := rec.Body.String()
		for _, want := range []string{"prefers-color-scheme: dark", `data-theme="dark"`} {
			if !strings.Contains(body, want) {
				t.Errorf("style.css missing %q", want)
			}
		}
	})

	t.Run("theme.js", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/theme.js", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		body := rec.Body.String()
		if !strings.Contains(body, "arcade-theme") {
			t.Errorf("theme.js missing storage key")
		}
	})

	t.Run("2048.css", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/2048.css", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/css") {
			t.Errorf("Content-Type = %q, want text/css", ct)
		}
		body := rec.Body.String()
		for _, want := range []string{"prefers-color-scheme: dark", `data-theme="dark"`, "--g2048-board"} {
			if !strings.Contains(body, want) {
				t.Errorf("2048.css missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("2048.js", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/2048.js", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		body := rec.Body.String()
		for _, want := range []string{"arcade-2048-state", "arcade-2048-best"} {
			if !strings.Contains(body, want) {
				t.Errorf("2048.js missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("checkers.css", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/checkers.css", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/css") {
			t.Errorf("Content-Type = %q, want text/css", ct)
		}
		body := rec.Body.String()
		for _, want := range []string{"prefers-color-scheme: dark", `data-theme="dark"`, "--chk-felt"} {
			if !strings.Contains(body, want) {
				t.Errorf("checkers.css missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("checkers.js", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/checkers.js", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		body := rec.Body.String()
		for _, want := range []string{"arcade-checkers-state", "arcade-checkers-stats"} {
			if !strings.Contains(body, want) {
				t.Errorf("checkers.js missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("four-across.css", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/four-across.css", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/css") {
			t.Errorf("Content-Type = %q, want text/css", ct)
		}
		body := rec.Body.String()
		for _, want := range []string{"prefers-color-scheme: dark", `data-theme="dark"`, "--fa-felt"} {
			if !strings.Contains(body, want) {
				t.Errorf("four-across.css missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("four-across.js", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/four-across.js", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		body := rec.Body.String()
		for _, want := range []string{"arcade-four-across-state", "arcade-four-across-stats"} {
			if !strings.Contains(body, want) {
				t.Errorf("four-across.js missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("minesweeper.css", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/minesweeper.css", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/css") {
			t.Errorf("Content-Type = %q, want text/css", ct)
		}
		body := rec.Body.String()
		for _, want := range []string{"prefers-color-scheme: dark", `data-theme="dark"`, "--ms-accent"} {
			if !strings.Contains(body, want) {
				t.Errorf("minesweeper.css missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("minesweeper.js", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/minesweeper.js", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		body := rec.Body.String()
		for _, want := range []string{"arcade-minesweeper-best", "arcade-minesweeper-prefs"} {
			if !strings.Contains(body, want) {
				t.Errorf("minesweeper.js missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("sea-battle.css", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/sea-battle.css", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/css") {
			t.Errorf("Content-Type = %q, want text/css", ct)
		}
		body := rec.Body.String()
		for _, want := range []string{"prefers-color-scheme: dark", `data-theme="dark"`, "--sb-water"} {
			if !strings.Contains(body, want) {
				t.Errorf("sea-battle.css missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("sea-battle.js", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/sea-battle.js", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		body := rec.Body.String()
		if !strings.Contains(body, "arcade-sea-battle-stats") {
			t.Errorf("sea-battle.js missing storage key")
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("human-or-robot.css", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/human-or-robot.css", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/css") {
			t.Errorf("Content-Type = %q, want text/css", ct)
		}
		body := rec.Body.String()
		for _, want := range []string{"prefers-color-scheme: dark", `data-theme="dark"`, "--hor-human-bg"} {
			if !strings.Contains(body, want) {
				t.Errorf("human-or-robot.css missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("human-or-robot.js", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/human-or-robot.js", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		body := rec.Body.String()
		if !strings.Contains(body, "/api/games/human-or-robot") {
			t.Errorf("human-or-robot.js missing API base path")
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("five-to-die.css", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/five-to-die.css", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/css") {
			t.Errorf("Content-Type = %q, want text/css", ct)
		}
		body := rec.Body.String()
		for _, want := range []string{"prefers-color-scheme: dark", `data-theme="dark"`, "--ftd-felt"} {
			if !strings.Contains(body, want) {
				t.Errorf("five-to-die.css missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})

	t.Run("five-to-die.js", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/static/five-to-die.js", nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
		body := rec.Body.String()
		for _, want := range []string{"arcade-five-to-die-state", "arcade-five-to-die-best"} {
			if !strings.Contains(body, want) {
				t.Errorf("five-to-die.js missing %q", want)
			}
		}
		assertNoExternalLinks(t, body)
	})
}

func TestHealthz(t *testing.T) {
	h := newServer(defaultGames())
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /healthz status = %d, want %d", rec.Code, http.StatusOK)
	}
	if got := rec.Body.String(); got != "ok\n" {
		t.Errorf("body = %q, want %q", got, "ok\n")
	}
}

func TestEmptyGameList(t *testing.T) {
	h := newServer(nil)
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET / status = %d, want %d", rec.Code, http.StatusOK)
	}
	if !strings.Contains(rec.Body.String(), "No games yet.") {
		t.Errorf("expected empty state message on landing page")
	}
}
