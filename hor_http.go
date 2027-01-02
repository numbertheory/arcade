package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
)

const horMaxBodyBytes = 256 * 1024

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeJSONError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func requireHorStore(w http.ResponseWriter, store HorPuzzleStore) bool {
	if store == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "Human or Robot! database is not configured (set DATABASE_URL or run via docker compose).")
		return false
	}
	return true
}

func registerHorRoutes(mux *http.ServeMux, store HorPuzzleStore) {
	mux.HandleFunc("GET /api/games/human-or-robot/glossary", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, horTermGlossary)
	})

	mux.HandleFunc("GET /api/games/human-or-robot/puzzles", func(w http.ResponseWriter, r *http.Request) {
		if !requireHorStore(w, store) {
			return
		}
		list, err := store.ListMeta(r.Context())
		if err != nil {
			log.Printf("hor list puzzles error: %v", err)
			writeJSONError(w, http.StatusInternalServerError, "failed to load puzzles")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"puzzles": list})
	})

	mux.HandleFunc("PUT /api/games/human-or-robot/puzzles", func(w http.ResponseWriter, r *http.Request) {
		if !requireHorStore(w, store) {
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, horMaxBodyBytes)
		body, err := io.ReadAll(r.Body)
		if err != nil {
			writeJSONError(w, http.StatusBadRequest, "failed to read request body")
			return
		}
		var puzzle HorPuzzle
		if err := json.Unmarshal(body, &puzzle); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
			return
		}
		if err := ValidateAndNormalizeHorPuzzle(&puzzle); err != nil {
			writeJSONError(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		if err := store.Upsert(r.Context(), &puzzle); err != nil {
			log.Printf("hor upsert error: %v", err)
			writeJSONError(w, http.StatusInternalServerError, "failed to store puzzle")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":              true,
			"id":              puzzle.ID,
			"difficulty":      puzzle.Difficulty,
			"title":           puzzle.Title,
			"starting_cell":   puzzle.StartingCell,
			"deduction_steps": puzzle.DeductionSteps,
		})
	})

	mux.HandleFunc("GET /api/games/human-or-robot/puzzles/random", func(w http.ResponseWriter, r *http.Request) {
		if !requireHorStore(w, store) {
			return
		}
		diff := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("difficulty")))
		if diff != "" && diff != "easy" && diff != "medium" && diff != "hard" {
			writeJSONError(w, http.StatusBadRequest, "difficulty must be easy, medium, or hard")
			return
		}
		p, err := store.GetRandom(r.Context(), diff)
		if err != nil {
			if errors.Is(err, ErrHorNotFound) {
				writeJSONError(w, http.StatusNotFound, "no puzzles stored yet for that difficulty")
				return
			}
			log.Printf("hor random puzzle error: %v", err)
			writeJSONError(w, http.StatusInternalServerError, "failed to load puzzle")
			return
		}
		writeJSON(w, http.StatusOK, p.toPublic())
	})

	mux.HandleFunc("POST /api/games/human-or-robot/puzzles/{id}/check", func(w http.ResponseWriter, r *http.Request) {
		if !requireHorStore(w, store) {
			return
		}
		id := r.PathValue("id")
		p, err := store.GetByID(r.Context(), id)
		if err != nil {
			if errors.Is(err, ErrHorNotFound) {
				writeJSONError(w, http.StatusNotFound, "puzzle not found")
				return
			}
			log.Printf("hor get puzzle error: %v", err)
			writeJSONError(w, http.StatusInternalServerError, "failed to load puzzle")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 16*1024)
		var req struct {
			Revealed []string `json:"revealed"`
			Target   string   `json:"target"`
			Guess    string   `json:"guess"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
			return
		}
		res, err := CheckHorGuess(p, req.Revealed, req.Target, req.Guess)
		if err != nil {
			writeJSONError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/games/human-or-robot/puzzles/{id}/hint", func(w http.ResponseWriter, r *http.Request) {
		if !requireHorStore(w, store) {
			return
		}
		id := r.PathValue("id")
		p, err := store.GetByID(r.Context(), id)
		if err != nil {
			if errors.Is(err, ErrHorNotFound) {
				writeJSONError(w, http.StatusNotFound, "puzzle not found")
				return
			}
			log.Printf("hor get puzzle error: %v", err)
			writeJSONError(w, http.StatusInternalServerError, "failed to load puzzle")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 16*1024)
		var req struct {
			Revealed []string `json:"revealed"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
			return
		}
		res, err := GetHorHint(p, req.Revealed)
		if err != nil {
			writeJSONError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, res)
	})
}
