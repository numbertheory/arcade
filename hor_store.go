package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"strings"
	"sync"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

var ErrHorNotFound = errors.New("puzzle not found")

// HorPuzzleStore abstracts persistence for Human or Robot! puzzles.
type HorPuzzleStore interface {
	Upsert(ctx context.Context, p *HorPuzzle) error
	GetByID(ctx context.Context, id string) (*HorPuzzle, error)
	GetRandom(ctx context.Context, difficulty string) (*HorPuzzle, error)
	ListMeta(ctx context.Context) ([]HorPuzzleMeta, error)
}

// PostgresHorStore stores Human or Robot! puzzles in PostgreSQL.
type PostgresHorStore struct {
	db *sql.DB
}

func openPostgresHorStore(ctx context.Context, dsn string) (*PostgresHorStore, error) {
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, fmt.Errorf("open postgres: %w", err)
	}
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(4)
	db.SetConnMaxLifetime(30 * time.Minute)

	// Retry briefly so docker compose cold-starts stay smooth.
	var pingErr error
	for attempt := 1; attempt <= 10; attempt++ {
		pingCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		pingErr = db.PingContext(pingCtx)
		cancel()
		if pingErr == nil {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if pingErr != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping postgres: %w", pingErr)
	}

	store := &PostgresHorStore{db: db}
	if err := store.migrate(ctx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate postgres: %w", err)
	}
	return store, nil
}

func (s *PostgresHorStore) Close() error {
	return s.db.Close()
}

func (s *PostgresHorStore) migrate(ctx context.Context) error {
	const ddl = `
CREATE TABLE IF NOT EXISTS human_or_robot_puzzles (
	id              TEXT PRIMARY KEY,
	difficulty      TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
	title           TEXT NOT NULL DEFAULT '',
	starting_cell   TEXT NOT NULL CHECK (starting_cell ~ '^[A-D][1-5]$'),
	cells           JSONB NOT NULL,
	deduction_steps INTEGER NOT NULL CHECK (deduction_steps >= 1),
	created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hor_puzzles_difficulty
	ON human_or_robot_puzzles (difficulty);
`
	_, err := s.db.ExecContext(ctx, ddl)
	return err
}

func (s *PostgresHorStore) Upsert(ctx context.Context, p *HorPuzzle) error {
	cellsJSON, err := json.Marshal(p.Cells)
	if err != nil {
		return fmt.Errorf("marshal cells: %w", err)
	}
	const q = `
INSERT INTO human_or_robot_puzzles (id, difficulty, title, starting_cell, cells, deduction_steps, updated_at)
VALUES ($1, $2, $3, $4, $5::jsonb, $6, NOW())
ON CONFLICT (id) DO UPDATE SET
	difficulty      = EXCLUDED.difficulty,
	title           = EXCLUDED.title,
	starting_cell   = EXCLUDED.starting_cell,
	cells           = EXCLUDED.cells,
	deduction_steps = EXCLUDED.deduction_steps,
	updated_at      = NOW()
`
	_, err = s.db.ExecContext(ctx, q, p.ID, p.Difficulty, p.Title, p.StartingCell, string(cellsJSON), p.DeductionSteps)
	return err
}

func (s *PostgresHorStore) GetByID(ctx context.Context, id string) (*HorPuzzle, error) {
	const q = `
SELECT id, difficulty, title, starting_cell, cells, deduction_steps
FROM human_or_robot_puzzles
WHERE id = $1
`
	return s.scanOne(s.db.QueryRowContext(ctx, q, id))
}

func (s *PostgresHorStore) GetRandom(ctx context.Context, difficulty string) (*HorPuzzle, error) {
	difficulty = strings.ToLower(strings.TrimSpace(difficulty))
	if difficulty != "" {
		const q = `
SELECT id, difficulty, title, starting_cell, cells, deduction_steps
FROM human_or_robot_puzzles
WHERE difficulty = $1
ORDER BY RANDOM()
LIMIT 1
`
		return s.scanOne(s.db.QueryRowContext(ctx, q, difficulty))
	}
	const q = `
SELECT id, difficulty, title, starting_cell, cells, deduction_steps
FROM human_or_robot_puzzles
ORDER BY RANDOM()
LIMIT 1
`
	return s.scanOne(s.db.QueryRowContext(ctx, q))
}

func (s *PostgresHorStore) scanOne(row *sql.Row) (*HorPuzzle, error) {
	var p HorPuzzle
	var cellsJSON []byte
	if err := row.Scan(&p.ID, &p.Difficulty, &p.Title, &p.StartingCell, &cellsJSON, &p.DeductionSteps); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrHorNotFound
		}
		return nil, err
	}
	if err := json.Unmarshal(cellsJSON, &p.Cells); err != nil {
		return nil, fmt.Errorf("unmarshal cells: %w", err)
	}
	return &p, nil
}

func (s *PostgresHorStore) ListMeta(ctx context.Context) ([]HorPuzzleMeta, error) {
	const q = `
SELECT id, difficulty, title, starting_cell, deduction_steps, created_at
FROM human_or_robot_puzzles
ORDER BY created_at DESC
`
	rows, err := s.db.QueryContext(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]HorPuzzleMeta, 0)
	for rows.Next() {
		var m HorPuzzleMeta
		var ts time.Time
		if err := rows.Scan(&m.ID, &m.Difficulty, &m.Title, &m.StartingCell, &m.DeductionSteps, &ts); err != nil {
			return nil, err
		}
		m.CreatedAt = ts.UTC().Format(time.RFC3339)
		out = append(out, m)
	}
	return out, rows.Err()
}

// MemoryHorStore is an in-memory implementation used for tests.
type MemoryHorStore struct {
	mu      sync.RWMutex
	puzzles map[string]HorPuzzle
	created map[string]time.Time
}

func newMemoryHorStore() *MemoryHorStore {
	return &MemoryHorStore{
		puzzles: make(map[string]HorPuzzle),
		created: make(map[string]time.Time),
	}
}

func cloneHorPuzzle(p HorPuzzle) *HorPuzzle {
	raw, _ := json.Marshal(p)
	var copyP HorPuzzle
	_ = json.Unmarshal(raw, &copyP)
	return &copyP
}

func (m *MemoryHorStore) Upsert(_ context.Context, p *HorPuzzle) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.puzzles[p.ID] = *cloneHorPuzzle(*p)
	if _, ok := m.created[p.ID]; !ok {
		m.created[p.ID] = time.Now().UTC()
	}
	return nil
}

func (m *MemoryHorStore) GetByID(_ context.Context, id string) (*HorPuzzle, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	p, ok := m.puzzles[id]
	if !ok {
		return nil, ErrHorNotFound
	}
	return cloneHorPuzzle(p), nil
}

func (m *MemoryHorStore) GetRandom(_ context.Context, difficulty string) (*HorPuzzle, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	difficulty = strings.ToLower(strings.TrimSpace(difficulty))
	candidates := make([]HorPuzzle, 0, len(m.puzzles))
	for _, p := range m.puzzles {
		if difficulty == "" || p.Difficulty == difficulty {
			candidates = append(candidates, p)
		}
	}
	if len(candidates) == 0 {
		return nil, ErrHorNotFound
	}
	pick := candidates[rand.IntN(len(candidates))]
	return cloneHorPuzzle(pick), nil
}

func (m *MemoryHorStore) ListMeta(_ context.Context) ([]HorPuzzleMeta, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]HorPuzzleMeta, 0, len(m.puzzles))
	for id, p := range m.puzzles {
		out = append(out, HorPuzzleMeta{
			ID:             p.ID,
			Difficulty:     p.Difficulty,
			Title:          p.Title,
			StartingCell:   p.StartingCell,
			DeductionSteps: p.DeductionSteps,
			CreatedAt:      m.created[id].Format(time.RFC3339),
		})
	}
	return out, nil
}
