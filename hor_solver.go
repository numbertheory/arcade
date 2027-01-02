package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/bits"
	"regexp"
	"sort"
	"strings"
)

const (
	horRows      = 5
	horCols      = 4
	horCellCount = horRows * horCols
	horAllMask   = uint32((1 << horCellCount) - 1)
)

// horAllowedNames is the exact curated pool supplied for Human or Robot!.
var horAllowedNames = []string{
	"Aaron", "Abigail", "Adam", "Ava",
	"Benjamin", "Bella", "Brandon", "Brooke",
	"Caleb", "Chloe", "Cameron", "Claire",
	"Daniel", "Daisy", "David", "Dylan",
	"Ethan", "Ella", "Emily", "Evan",
	"Finn", "Faith", "Felix", "Freya",
	"Gabriel", "Grace", "George", "Georgia",
	"Henry", "Hannah", "Hugo", "Hazel",
	"Isaac", "Isabella", "Ian", "Ivy",
	"Jack", "Julia", "James", "Jasmine",
	"Kai", "Katherine", "Kevin", "Kimberly",
	"Liam", "Lily", "Lucas", "Lucy",
	"Mason", "Mia", "Michael", "Maya",
	"Noah", "Nora", "Nathan", "Natalie",
	"Oliver", "Olivia", "Oscar", "Owen",
	"Paul", "Penelope", "Peter", "Piper",
	"Quinn", "Queenie", "Quentin", "Quincy",
	"Ryan", "Ruby", "Robert", "Ruth",
	"Samuel", "Sophie", "Sebastian", "Sarah",
	"Thomas", "Taylor", "Theo", "Tessa",
	"Ulysses", "Uma", "Uri", "Ursula",
	"Victor", "Victoria", "Vincent", "Violet",
	"William", "Willow", "Wyatt", "Wendy",
	"Xavier", "Xena", "Xander", "Ximena",
	"Yusuf", "Yasmin", "Yuri", "Yvonne",
	"Zachary", "Zoe", "Zane", "Zara",
}

// horAllowedJobs maps canonical job names to their emoji figures.
var horAllowedJobs = map[string]string{
	"Doctor":              "🧑‍⚕️",
	"Nurse":               "👩‍⚕️",
	"Teacher":             "👩‍🏫",
	"Student":             "🧑‍🎓",
	"Police officer":      "👮",
	"Firefighter":         "🧑‍🚒",
	"Construction worker": "👷",
	"Farmer":              "🧑‍🌾",
	"Chef":                "🧑‍🍳",
	"Artist":              "🧑‍🎨",
	"Singer":              "🧑‍🎤",
	"Pilot":               "🧑‍✈️",
	"Astronaut":           "🧑‍🚀",
	"Judge":               "🧑‍⚖️",
	"Detective":           "🕵️",
	"Scientist":           "🧑‍🔬",
	"Technologist":        "🧑‍💻",
	"Mechanic":            "🧑‍🔧",
	"Welder":              "🧑‍🏭",
	"Office worker":       "🧑‍💼",
	"Businessperson":      "🧑‍💼",
	"Librarian":           "📚",
	"Writer":              "✍️",
	"Photographer":        "📷",
	"Filmmaker":           "🎬",
	"Musician":            "🎸",
	"Dancer":              "💃",
	"Actor":               "🎭",
	"Athlete":             "🏃",
	"Coach":               "🧑‍🏫",
	"Lifeguard":           "🛟",
	"Sailor":              "⚓",
	"Fisher":              "🎣",
	"Gardener":            "🧑‍🌾",
	"Veterinarian":        "🐾",
	"Dentist":             "🦷",
	"Pharmacist":          "💊",
	"Delivery driver":     "🚚",
	"Truck driver":        "🚛",
	"Taxi driver":         "🚕",
	"Train operator":      "🚆",
	"Bus driver":          "🚌",
	"Barista":             "☕",
	"Waiter":              "🍝",
	"Hairdresser":         "💇",
	"Cleaner":             "🧹",
	"Miner":               "⛏️",
	"Mason":               "🧱",
}

// horTermGlossary defines clarifying rule text for the Inspect feature.
var horTermGlossary = map[string]string{
	"neighbors":        "Neighbors always include diagonal neighbors. A card can have up to 8 neighbors.",
	"common_neighbors": "Common neighbors (or 'shared' neighbors) are cards that neighbor both people, excluding the two people themselves.",
	"connected":        "Connected means a chain of up/down/left/right (orthogonal) adjacency strictly inside the referenced group. A single character counts as connected.",
	"between":          "In between (or between) means only the cards strictly between the two named cards, not including either endpoint.",
	"above_below":      "Above/below always means somewhere in the same column. Directly above/below means the immediate vertical neighbor.",
	"left_right":       "To the left/right always means somewhere in the same row. Directly left/right means the immediate horizontal neighbor.",
	"all":              "'All' always guarantees at least one exists in that group (not necessarily more than one).",
	"both":             "'Both' means there are exactly 2 in that group.",
	"edges":            "The edges are the 14 cards around the outside perimeter of the grid, including the 4 corners.",
	"corners":          "The corners are the 4 outer corner cards: A1, D1, A5, and D5.",
	"the_most":         "'The most' always means uniquely the most — no other card or group can tie.",
	"even_odd":         "Even numbers include 0, 2, 4, 6... Odd numbers are 1, 3, 5, 7...",
	"in_total":         "'In total' means the combined sum across all referenced groups (one group may contribute 0).",
	"more":             "'More than' does not require the smaller group to have at least one.",
	"if_then":          "'If A then B' does NOT mean 'If not A then not B'. It does imply 'If not B then not A' (contrapositive).",
	"truth":            "Everyone speaks the truth, even robots. Professions never determine human vs. robot unless clues prove it.",
}

var horNameSet map[string]string
var horJobCanonical map[string]string
var horSortedJobs []string
var horPosRegex = regexp.MustCompile(`^[A-D][1-5]$`)

func init() {
	horNameSet = make(map[string]string, len(horAllowedNames))
	for _, n := range horAllowedNames {
		horNameSet[strings.ToLower(n)] = n
	}
	horJobCanonical = make(map[string]string, len(horAllowedJobs))
	horSortedJobs = make([]string, 0, len(horAllowedJobs))
	for j := range horAllowedJobs {
		horJobCanonical[strings.ToLower(j)] = j
		horSortedJobs = append(horSortedJobs, j)
	}
	// Longer job names first so "Police officer" matches cleanly before shorter substrings.
	sort.Slice(horSortedJobs, func(i, j int) bool {
		return len(horSortedJobs[i]) > len(horSortedJobs[j])
	})
}

// HorPuzzle represents a full validated Human or Robot! puzzle stored in Postgres.
type HorPuzzle struct {
	ID             string    `json:"id"`
	Difficulty     string    `json:"difficulty"`
	Title          string    `json:"title"`
	StartingCell   string    `json:"starting_cell"`
	Cells          []HorCell `json:"cells"`
	DeductionSteps int       `json:"deduction_steps"`
}

// HorCell represents one of the 20 characters on the 5x4 grid.
type HorCell struct {
	Pos   string          `json:"pos"`
	Name  string          `json:"name"`
	Job   string          `json:"job"`
	Emoji string          `json:"emoji"`
	Role  string          `json:"role"`
	Clue  string          `json:"clue"`
	Refs  HorClueRefs     `json:"refs"`
	Terms []string        `json:"terms,omitempty"`
	Logic json.RawMessage `json:"logic"`
}

// HorClueRefs lists names and jobs referenced in a clue for highlighting & bounce feedback.
type HorClueRefs struct {
	Names []string `json:"names"`
	Jobs  []string `json:"jobs"`
}

// HorPublicCell is sent to the browser without leaking role/clue for unrevealed cells.
type HorPublicCell struct {
	Pos      string       `json:"pos"`
	Name     string       `json:"name"`
	Job      string       `json:"job"`
	Emoji    string       `json:"emoji"`
	Revealed bool         `json:"revealed"`
	Role     string       `json:"role,omitempty"`
	Clue     string       `json:"clue,omitempty"`
	Refs     *HorClueRefs `json:"refs,omitempty"`
	Terms    []string     `json:"terms,omitempty"`
}

// HorPublicPuzzle is the spoiler-free initial payload sent to the client.
type HorPublicPuzzle struct {
	ID           string          `json:"id"`
	Difficulty   string          `json:"difficulty"`
	Title        string          `json:"title"`
	StartingCell string          `json:"starting_cell"`
	Cells        []HorPublicCell `json:"cells"`
}

// HorPuzzleMeta is used in metadata listing endpoints (no spoilers).
type HorPuzzleMeta struct {
	ID             string `json:"id"`
	Difficulty     string `json:"difficulty"`
	Title          string `json:"title"`
	StartingCell   string `json:"starting_cell"`
	DeductionSteps int    `json:"deduction_steps"`
	CreatedAt      string `json:"created_at"`
}

// HorCheckResult reports the result of checking a single logical guess.
type HorCheckResult struct {
	OK       bool           `json:"ok"`
	Reason   string         `json:"reason"` // "correct" | "not_deducible" | "wrong" | "already_revealed"
	Message  string         `json:"message"`
	Cell     *HorPublicCell `json:"cell,omitempty"`
	Complete bool           `json:"complete"`
}

// HorHintResult identifies one currently logically deducible unrevealed cell.
type HorHintResult struct {
	OK          bool     `json:"ok"`
	Pos         string   `json:"pos,omitempty"`
	Name        string   `json:"name,omitempty"`
	ClueSources []string `json:"clue_sources,omitempty"`
	Message     string   `json:"message"`
}

func horPosToIndex(pos string) (int, bool) {
	if !horPosRegex.MatchString(pos) {
		return -1, false
	}
	c := int(pos[0] - 'A')
	r := int(pos[1] - '1')
	return r*horCols + c, true
}

func horIndexToPos(idx int) string {
	r := idx / horCols
	c := idx % horCols
	return fmt.Sprintf("%c%d", 'A'+c, r+1)
}

func horNewPuzzleID() string {
	var b [6]byte
	if _, err := rand.Read(b[:]); err == nil {
		return "hor-" + hex.EncodeToString(b[:])
	}
	return "hor-puzzle"
}

func horGridPositions() []string {
	out := make([]string, 0, horCellCount)
	for r := 0; r < horRows; r++ {
		for c := 0; c < horCols; c++ {
			out = append(out, fmt.Sprintf("%c%d", 'A'+c, r+1))
		}
	}
	return out
}

func (p *HorPuzzle) toPublic() HorPublicPuzzle {
	cells := make([]HorPublicCell, len(p.Cells))
	for i, c := range p.Cells {
		pc := HorPublicCell{
			Pos:   c.Pos,
			Name:  c.Name,
			Job:   c.Job,
			Emoji: c.Emoji,
		}
		if c.Pos == p.StartingCell {
			refs := c.Refs
			pc.Revealed = true
			pc.Role = c.Role
			pc.Clue = c.Clue
			pc.Refs = &refs
			pc.Terms = c.Terms
		}
		cells[i] = pc
	}
	return HorPublicPuzzle{
		ID:           p.ID,
		Difficulty:   p.Difficulty,
		Title:        p.Title,
		StartingCell: p.StartingCell,
		Cells:        cells,
	}
}

/* ---- Structured Clue AST Compiler ---- */

type horSetExpr struct {
	Type  string       `json:"type"`
	Cell  string       `json:"cell,omitempty"`
	CellA string       `json:"cell_a,omitempty"`
	CellB string       `json:"cell_b,omitempty"`
	Row   int          `json:"row,omitempty"`
	Col   string       `json:"col,omitempty"`
	Job   string       `json:"job,omitempty"`
	A     *horSetExpr  `json:"a,omitempty"`
	B     *horSetExpr  `json:"b,omitempty"`
	Sets  []horSetExpr `json:"sets,omitempty"`
}

type horPredExpr struct {
	Type      string        `json:"type"`
	Args      []horPredExpr `json:"args,omitempty"`
	Arg       *horPredExpr  `json:"arg,omitempty"`
	If        *horPredExpr  `json:"if,omitempty"`
	Then      *horPredExpr  `json:"then,omitempty"`
	Cell      string        `json:"cell,omitempty"`
	Role      string        `json:"role,omitempty"`
	Set       *horSetExpr   `json:"set,omitempty"`
	Op        string        `json:"op,omitempty"`
	Value     int           `json:"value,omitempty"`
	Parity    string        `json:"parity,omitempty"`
	LeftSet   *horSetExpr   `json:"left_set,omitempty"`
	LeftRole  string        `json:"left_role,omitempty"`
	RightSet  *horSetExpr   `json:"right_set,omitempty"`
	RightRole string        `json:"right_role,omitempty"`
	MinCount  int           `json:"min_count,omitempty"`
	Groups    string        `json:"groups,omitempty"` // "rows" | "cols" | "cells"
	Target    any           `json:"target,omitempty"`
	Metric    string        `json:"metric,omitempty"` // "role_count" | "role_neighbor_count"
	In        *horSetExpr   `json:"in,omitempty"`
	CellRole  string        `json:"cell_role,omitempty"` // "any" | "robot" | "human"
	Pred      *horPredExpr  `json:"pred,omitempty"`
	MatchOp   string        `json:"match_op,omitempty"`
	MatchVal  int           `json:"match_value,omitempty"`
}

type horCompiledCtx struct {
	posByName map[string]int
	posByIdx  [horCellCount]string
	jobMasks  map[string]uint32
	selfIdx   int
	charIdx   int // -1 unless inside count_cells_matching
	refsNames map[string]bool
	refsJobs  map[string]bool
	terms     map[string]bool
}

func newHorCompiledCtx(cells []HorCell) *horCompiledCtx {
	ctx := &horCompiledCtx{
		posByName: make(map[string]int, horCellCount),
		jobMasks:  make(map[string]uint32),
		charIdx:   -1,
		refsNames: make(map[string]bool),
		refsJobs:  make(map[string]bool),
		terms:     make(map[string]bool),
	}
	for i, c := range cells {
		ctx.posByName[strings.ToLower(c.Name)] = i
		ctx.posByIdx[i] = c.Pos
		ctx.jobMasks[strings.ToLower(c.Job)] |= uint32(1 << i)
	}
	return ctx
}

func (ctx *horCompiledCtx) resolveCell(ref string) (int, error) {
	ref = strings.TrimSpace(ref)
	switch strings.ToLower(ref) {
	case "self", "$self", "me":
		return ctx.selfIdx, nil
	case "$char", "char":
		if ctx.charIdx < 0 {
			return -1, errors.New("$char used outside count_cells_matching")
		}
		return ctx.charIdx, nil
	}
	if idx, ok := horPosToIndex(strings.ToUpper(ref)); ok {
		return idx, nil
	}
	if idx, ok := ctx.posByName[strings.ToLower(ref)]; ok {
		return idx, nil
	}
	return -1, fmt.Errorf("unknown cell reference %q", ref)
}

func horRowMask(row1 int) (uint32, error) {
	if row1 < 1 || row1 > horRows {
		return 0, fmt.Errorf("row %d out of range 1..%d", row1, horRows)
	}
	r := row1 - 1
	return uint32(0x0F << (r * horCols)), nil
}

func horColMask(col string) (uint32, error) {
	col = strings.ToUpper(strings.TrimSpace(col))
	if len(col) != 1 || col[0] < 'A' || col[0] > 'D' {
		return 0, fmt.Errorf("column %q out of range A..D", col)
	}
	c := int(col[0] - 'A')
	var m uint32
	for r := 0; r < horRows; r++ {
		m |= 1 << (r*horCols + c)
	}
	return m, nil
}

func horNeighborsMask(idx int) uint32 {
	r := idx / horCols
	c := idx % horCols
	var m uint32
	for dr := -1; dr <= 1; dr++ {
		nr := r + dr
		if nr < 0 || nr >= horRows {
			continue
		}
		for dc := -1; dc <= 1; dc++ {
			if dr == 0 && dc == 0 {
				continue
			}
			nc := c + dc
			if nc < 0 || nc >= horCols {
				continue
			}
			m |= 1 << (nr*horCols + nc)
		}
	}
	return m
}

func horEdgesMask() uint32 {
	var m uint32
	for r := 0; r < horRows; r++ {
		for c := 0; c < horCols; c++ {
			if r == 0 || r == horRows-1 || c == 0 || c == horCols-1 {
				m |= 1 << (r*horCols + c)
			}
		}
	}
	return m
}

func horCornersMask() uint32 {
	return (1 << 0) | (1 << (horCols - 1)) | (1 << ((horRows - 1) * horCols)) | (1 << (horCellCount - 1))
}

func horBetweenMask(a, b int) (uint32, error) {
	ra, ca := a/horCols, a%horCols
	rb, cb := b/horCols, b%horCols
	var m uint32
	if ra == rb {
		lo, hi := ca, cb
		if lo > hi {
			lo, hi = hi, lo
		}
		for c := lo + 1; c < hi; c++ {
			m |= 1 << (ra*horCols + c)
		}
		return m, nil
	}
	if ca == cb {
		lo, hi := ra, rb
		if lo > hi {
			lo, hi = hi, lo
		}
		for r := lo + 1; r < hi; r++ {
			m |= 1 << (r*horCols + ca)
		}
		return m, nil
	}
	dr := rb - ra
	dc := cb - ca
	if absInt(dr) == absInt(dc) {
		sr := 1
		if dr < 0 {
			sr = -1
		}
		sc := 1
		if dc < 0 {
			sc = -1
		}
		r, c := ra+sr, ca+sc
		for r != rb || c != cb {
			m |= 1 << (r*horCols + c)
			r += sr
			c += sc
		}
		return m, nil
	}
	return 0, fmt.Errorf("cells %s and %s are not in the same row, column, or diagonal", horIndexToPos(a), horIndexToPos(b))
}

func absInt(x int) int {
	if x < 0 {
		return -x
	}
	return x
}

func (ctx *horCompiledCtx) compileSet(s *horSetExpr) (uint32, error) {
	if s == nil {
		return 0, errors.New("missing set expression")
	}
	switch s.Type {
	case "all":
		return horAllMask, nil
	case "edges":
		ctx.terms["edges"] = true
		return horEdgesMask(), nil
	case "corners":
		ctx.terms["corners"] = true
		return horCornersMask(), nil
	case "interior":
		return horAllMask &^ horEdgesMask(), nil
	case "row":
		return horRowMask(s.Row)
	case "col":
		return horColMask(s.Col)
	case "job":
		canon, ok := horJobCanonical[strings.ToLower(strings.TrimSpace(s.Job))]
		if !ok {
			return 0, fmt.Errorf("unknown job %q in set expression", s.Job)
		}
		ctx.refsJobs[canon] = true
		return ctx.jobMasks[strings.ToLower(canon)], nil
	case "cell":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		return uint32(1 << idx), nil
	case "neighbors":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		ctx.terms["neighbors"] = true
		return horNeighborsMask(idx), nil
	case "common_neighbors":
		a, err := ctx.resolveCell(s.CellA)
		if err != nil {
			return 0, err
		}
		b, err := ctx.resolveCell(s.CellB)
		if err != nil {
			return 0, err
		}
		ctx.terms["neighbors"] = true
		ctx.terms["common_neighbors"] = true
		return horNeighborsMask(a) & horNeighborsMask(b), nil
	case "above":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		ctx.terms["above_below"] = true
		r, c := idx/horCols, idx%horCols
		var m uint32
		for rr := 0; rr < r; rr++ {
			m |= 1 << (rr*horCols + c)
		}
		return m, nil
	case "below":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		ctx.terms["above_below"] = true
		r, c := idx/horCols, idx%horCols
		var m uint32
		for rr := r + 1; rr < horRows; rr++ {
			m |= 1 << (rr*horCols + c)
		}
		return m, nil
	case "left":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		ctx.terms["left_right"] = true
		r, c := idx/horCols, idx%horCols
		var m uint32
		for cc := 0; cc < c; cc++ {
			m |= 1 << (r*horCols + cc)
		}
		return m, nil
	case "right":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		ctx.terms["left_right"] = true
		r, c := idx/horCols, idx%horCols
		var m uint32
		for cc := c + 1; cc < horCols; cc++ {
			m |= 1 << (r*horCols + cc)
		}
		return m, nil
	case "directly_above":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		ctx.terms["above_below"] = true
		r, c := idx/horCols, idx%horCols
		if r == 0 {
			return 0, nil
		}
		return uint32(1 << ((r-1)*horCols + c)), nil
	case "directly_below":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		ctx.terms["above_below"] = true
		r, c := idx/horCols, idx%horCols
		if r == horRows-1 {
			return 0, nil
		}
		return uint32(1 << ((r+1)*horCols + c)), nil
	case "directly_left":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		ctx.terms["left_right"] = true
		r, c := idx/horCols, idx%horCols
		if c == 0 {
			return 0, nil
		}
		return uint32(1 << (r*horCols + (c - 1))), nil
	case "directly_right":
		idx, err := ctx.resolveCell(s.Cell)
		if err != nil {
			return 0, err
		}
		ctx.terms["left_right"] = true
		r, c := idx/horCols, idx%horCols
		if c == horCols-1 {
			return 0, nil
		}
		return uint32(1 << (r*horCols + (c + 1))), nil
	case "between":
		a, err := ctx.resolveCell(s.CellA)
		if err != nil {
			return 0, err
		}
		b, err := ctx.resolveCell(s.CellB)
		if err != nil {
			return 0, err
		}
		ctx.terms["between"] = true
		return horBetweenMask(a, b)
	case "intersect":
		if len(s.Sets) > 0 {
			m := horAllMask
			for i := range s.Sets {
				sub, err := ctx.compileSet(&s.Sets[i])
				if err != nil {
					return 0, err
				}
				m &= sub
			}
			return m, nil
		}
		a, err := ctx.compileSet(s.A)
		if err != nil {
			return 0, err
		}
		b, err := ctx.compileSet(s.B)
		if err != nil {
			return 0, err
		}
		return a & b, nil
	case "union":
		if len(s.Sets) > 0 {
			var m uint32
			for i := range s.Sets {
				sub, err := ctx.compileSet(&s.Sets[i])
				if err != nil {
					return 0, err
				}
				m |= sub
			}
			return m, nil
		}
		a, err := ctx.compileSet(s.A)
		if err != nil {
			return 0, err
		}
		b, err := ctx.compileSet(s.B)
		if err != nil {
			return 0, err
		}
		return a | b, nil
	case "diff":
		a, err := ctx.compileSet(s.A)
		if err != nil {
			return 0, err
		}
		b, err := ctx.compileSet(s.B)
		if err != nil {
			return 0, err
		}
		return a &^ b, nil
	default:
		return 0, fmt.Errorf("unknown set type %q", s.Type)
	}
}

func horParseRole(role string) (isRobot bool, anyRole bool, err error) {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case "robot":
		return true, false, nil
	case "human":
		return false, false, nil
	case "any", "":
		return false, true, nil
	default:
		return false, false, fmt.Errorf("invalid role %q", role)
	}
}

func horRoleCount(mask, setMask uint32, isRobot, anyRole bool) int {
	if anyRole {
		return bits.OnesCount32(setMask)
	}
	if isRobot {
		return bits.OnesCount32(mask & setMask)
	}
	return bits.OnesCount32((^mask) & setMask)
}

func horCmpFn(op string) (func(int, int) bool, error) {
	switch strings.TrimSpace(op) {
	case "==", "=":
		return func(a, b int) bool { return a == b }, nil
	case "!=":
		return func(a, b int) bool { return a != b }, nil
	case "<":
		return func(a, b int) bool { return a < b }, nil
	case "<=":
		return func(a, b int) bool { return a <= b }, nil
	case ">":
		return func(a, b int) bool { return a > b }, nil
	case ">=":
		return func(a, b int) bool { return a >= b }, nil
	default:
		return nil, fmt.Errorf("invalid comparison operator %q", op)
	}
}

func horIsConnected(mask, setMask uint32, isRobot bool) bool {
	var sub uint32
	if isRobot {
		sub = mask & setMask
	} else {
		sub = (^mask) & setMask
	}
	if sub == 0 {
		return false
	}
	start := bits.TrailingZeros32(sub)
	visited := uint32(1 << start)
	queue := visited
	for queue != 0 {
		idx := bits.TrailingZeros32(queue)
		queue &^= 1 << idx
		r, c := idx/horCols, idx%horCols
		var adj uint32
		if r > 0 {
			adj |= 1 << (idx - horCols)
		}
		if r < horRows-1 {
			adj |= 1 << (idx + horCols)
		}
		if c > 0 {
			adj |= 1 << (idx - 1)
		}
		if c < horCols-1 {
			adj |= 1 << (idx + 1)
		}
		next := adj & sub &^ visited
		visited |= next
		queue |= next
	}
	return visited == sub
}

func (ctx *horCompiledCtx) compilePred(p *horPredExpr) (func(uint32) bool, error) {
	if p == nil {
		return nil, errors.New("nil predicate")
	}
	switch p.Type {
	case "and":
		if len(p.Args) == 0 {
			return nil, errors.New("and requires at least one arg")
		}
		fns := make([]func(uint32) bool, len(p.Args))
		for i := range p.Args {
			fn, err := ctx.compilePred(&p.Args[i])
			if err != nil {
				return nil, err
			}
			fns[i] = fn
		}
		return func(mask uint32) bool {
			for _, fn := range fns {
				if !fn(mask) {
					return false
				}
			}
			return true
		}, nil

	case "or":
		if len(p.Args) == 0 {
			return nil, errors.New("or requires at least one arg")
		}
		fns := make([]func(uint32) bool, len(p.Args))
		for i := range p.Args {
			fn, err := ctx.compilePred(&p.Args[i])
			if err != nil {
				return nil, err
			}
			fns[i] = fn
		}
		return func(mask uint32) bool {
			for _, fn := range fns {
				if fn(mask) {
					return true
				}
			}
			return false
		}, nil

	case "not":
		fn, err := ctx.compilePred(p.Arg)
		if err != nil {
			return nil, err
		}
		return func(mask uint32) bool { return !fn(mask) }, nil

	case "implies":
		ctx.terms["if_then"] = true
		ant, err := ctx.compilePred(p.If)
		if err != nil {
			return nil, err
		}
		cons, err := ctx.compilePred(p.Then)
		if err != nil {
			return nil, err
		}
		return func(mask uint32) bool { return !ant(mask) || cons(mask) }, nil

	case "is_role":
		idx, err := ctx.resolveCell(p.Cell)
		if err != nil {
			return nil, err
		}
		isRobot, anyRole, err := horParseRole(p.Role)
		if err != nil || anyRole {
			return nil, fmt.Errorf("is_role requires human or robot, got %q", p.Role)
		}
		bit := uint32(1 << idx)
		if isRobot {
			return func(mask uint32) bool { return (mask & bit) != 0 }, nil
		}
		return func(mask uint32) bool { return (mask & bit) == 0 }, nil

	case "count":
		setMask, err := ctx.compileSet(p.Set)
		if err != nil {
			return nil, err
		}
		isRobot, anyRole, err := horParseRole(p.Role)
		if err != nil {
			return nil, err
		}
		cmp, err := horCmpFn(p.Op)
		if err != nil {
			return nil, err
		}
		val := p.Value
		return func(mask uint32) bool {
			return cmp(horRoleCount(mask, setMask, isRobot, anyRole), val)
		}, nil

	case "parity":
		ctx.terms["even_odd"] = true
		setMask, err := ctx.compileSet(p.Set)
		if err != nil {
			return nil, err
		}
		isRobot, anyRole, err := horParseRole(p.Role)
		if err != nil || anyRole {
			return nil, fmt.Errorf("parity requires human or robot, got %q", p.Role)
		}
		wantOdd := false
		switch strings.ToLower(strings.TrimSpace(p.Parity)) {
		case "even":
			wantOdd = false
		case "odd":
			wantOdd = true
		default:
			return nil, fmt.Errorf("invalid parity %q", p.Parity)
		}
		return func(mask uint32) bool {
			c := horRoleCount(mask, setMask, isRobot, false)
			return (c&1 == 1) == wantOdd
		}, nil

	case "compare_counts":
		lMask, err := ctx.compileSet(p.LeftSet)
		if err != nil {
			return nil, err
		}
		rMask, err := ctx.compileSet(p.RightSet)
		if err != nil {
			return nil, err
		}
		lRob, lAny, err := horParseRole(p.LeftRole)
		if err != nil {
			return nil, err
		}
		rRob, rAny, err := horParseRole(p.RightRole)
		if err != nil {
			return nil, err
		}
		cmp, err := horCmpFn(p.Op)
		if err != nil {
			return nil, err
		}
		return func(mask uint32) bool {
			return cmp(horRoleCount(mask, lMask, lRob, lAny), horRoleCount(mask, rMask, rRob, rAny))
		}, nil

	case "connected":
		ctx.terms["connected"] = true
		setMask, err := ctx.compileSet(p.Set)
		if err != nil {
			return nil, err
		}
		isRobot, anyRole, err := horParseRole(p.Role)
		if err != nil || anyRole {
			return nil, fmt.Errorf("connected requires human or robot, got %q", p.Role)
		}
		minCount := p.MinCount
		if minCount < 1 {
			minCount = 1 // Rule 12: "All" guarantees >= 1.
		}
		return func(mask uint32) bool {
			c := horRoleCount(mask, setMask, isRobot, false)
			return c >= minCount && horIsConnected(mask, setMask, isRobot)
		}, nil

	case "unique_most":
		ctx.terms["the_most"] = true
		isRobot, anyRole, err := horParseRole(p.Role)
		if err != nil || anyRole {
			return nil, fmt.Errorf("unique_most requires human or robot, got %q", p.Role)
		}
		switch p.Groups {
		case "rows":
			rowMasks := make([]uint32, horRows)
			for r := 1; r <= horRows; r++ {
				rowMasks[r-1], _ = horRowMask(r)
			}
			var targetIdx int
			switch v := p.Target.(type) {
			case float64:
				targetIdx = int(v) - 1
			case int:
				targetIdx = v - 1
			default:
				return nil, fmt.Errorf("unique_most rows target must be 1..5, got %v", p.Target)
			}
			if targetIdx < 0 || targetIdx >= horRows {
				return nil, fmt.Errorf("unique_most rows target out of range: %d", targetIdx+1)
			}
			return func(mask uint32) bool {
				tScore := horRoleCount(mask, rowMasks[targetIdx], isRobot, false)
				for i := 0; i < horRows; i++ {
					if i != targetIdx && horRoleCount(mask, rowMasks[i], isRobot, false) >= tScore {
						return false
					}
				}
				return true
			}, nil

		case "cols":
			colMasks := make([]uint32, horCols)
			for c := 0; c < horCols; c++ {
				colMasks[c], _ = horColMask(string(rune('A' + c)))
			}
			tStr, ok := p.Target.(string)
			if !ok || len(strings.TrimSpace(tStr)) != 1 {
				return nil, fmt.Errorf("unique_most cols target must be A..D, got %v", p.Target)
			}
			targetIdx := int(strings.ToUpper(strings.TrimSpace(tStr))[0] - 'A')
			if targetIdx < 0 || targetIdx >= horCols {
				return nil, fmt.Errorf("unique_most cols target out of range: %q", tStr)
			}
			return func(mask uint32) bool {
				tScore := horRoleCount(mask, colMasks[targetIdx], isRobot, false)
				for i := 0; i < horCols; i++ {
					if i != targetIdx && horRoleCount(mask, colMasks[i], isRobot, false) >= tScore {
						return false
					}
				}
				return true
			}, nil

		case "cells":
			ctx.terms["neighbors"] = true
			tStr, ok := p.Target.(string)
			if !ok {
				return nil, fmt.Errorf("unique_most cells target must be a cell ref, got %v", p.Target)
			}
			targetIdx, err := ctx.resolveCell(tStr)
			if err != nil {
				return nil, err
			}
			var nMasks [horCellCount]uint32
			for i := 0; i < horCellCount; i++ {
				nMasks[i] = horNeighborsMask(i)
			}
			return func(mask uint32) bool {
				tScore := horRoleCount(mask, nMasks[targetIdx], isRobot, false)
				for i := 0; i < horCellCount; i++ {
					if i != targetIdx && horRoleCount(mask, nMasks[i], isRobot, false) >= tScore {
						return false
					}
				}
				return true
			}, nil
		default:
			return nil, fmt.Errorf("unique_most invalid groups %q", p.Groups)
		}

	case "count_cells_matching":
		inMask, err := ctx.compileSet(p.In)
		if err != nil {
			return nil, err
		}
		crRob, crAny, err := horParseRole(p.CellRole)
		if err != nil {
			return nil, err
		}
		cmp, err := horCmpFn(p.Op)
		if err != nil {
			return nil, err
		}
		var perCell []struct {
			idx int
			fn  func(uint32) bool
		}
		prevChar := ctx.charIdx
		for i := 0; i < horCellCount; i++ {
			if (inMask & (1 << i)) == 0 {
				continue
			}
			ctx.charIdx = i
			fn, err := ctx.compilePred(p.Pred)
			if err != nil {
				ctx.charIdx = prevChar
				return nil, err
			}
			perCell = append(perCell, struct {
				idx int
				fn  func(uint32) bool
			}{idx: i, fn: fn})
		}
		ctx.charIdx = prevChar
		val := p.Value
		return func(mask uint32) bool {
			matches := 0
			for _, item := range perCell {
				if !crAny {
					isR := (mask & (1 << item.idx)) != 0
					if isR != crRob {
						continue
					}
				}
				if item.fn(mask) {
					matches++
				}
			}
			return cmp(matches, val)
		}, nil

	case "count_groups_matching":
		isRobot, anyRole, err := horParseRole(p.Role)
		if err != nil {
			return nil, err
		}
		gCmp, err := horCmpFn(p.Op)
		if err != nil {
			return nil, err
		}
		mOp := p.MatchOp
		if mOp == "" {
			mOp = "=="
		}
		mCmp, err := horCmpFn(mOp)
		if err != nil {
			return nil, err
		}
		var groupMasks []uint32
		switch p.Groups {
		case "rows":
			for r := 1; r <= horRows; r++ {
				m, _ := horRowMask(r)
				groupMasks = append(groupMasks, m)
			}
		case "cols":
			for c := 0; c < horCols; c++ {
				m, _ := horColMask(string(rune('A' + c)))
				groupMasks = append(groupMasks, m)
			}
		default:
			return nil, fmt.Errorf("count_groups_matching invalid groups %q", p.Groups)
		}
		gVal := p.Value
		mVal := p.MatchVal
		return func(mask uint32) bool {
			hits := 0
			for _, gm := range groupMasks {
				if gCmp(horRoleCount(mask, gm, isRobot, anyRole), gVal) {
					hits++
				}
			}
			return mCmp(hits, mVal)
		}, nil

	default:
		return nil, fmt.Errorf("unknown predicate type %q", p.Type)
	}
}

func compileCellLogic(raw json.RawMessage, cells []HorCell, selfIdx int) (func(uint32) bool, []string, error) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return nil, nil, nil
	}
	var expr horPredExpr
	if err := json.Unmarshal(raw, &expr); err != nil {
		return nil, nil, fmt.Errorf("invalid logic JSON: %w", err)
	}
	ctx := newHorCompiledCtx(cells)
	ctx.selfIdx = selfIdx
	fn, err := ctx.compilePred(&expr)
	if err != nil {
		return nil, nil, err
	}
	terms := make([]string, 0, len(ctx.terms))
	for t := range ctx.terms {
		terms = append(terms, t)
	}
	sort.Strings(terms)
	return fn, terms, nil
}

func detectClueRefsAndTerms(clue string, cells []HorCell, existingTerms []string) (HorClueRefs, []string) {
	lower := strings.ToLower(clue)
	nameSeen := map[string]bool{}
	names := []string{}
	for _, c := range cells {
		re := regexp.MustCompile(`\b` + regexp.QuoteMeta(strings.ToLower(c.Name)) + `\b`)
		if re.MatchString(lower) && !nameSeen[c.Name] {
			nameSeen[c.Name] = true
			names = append(names, c.Name)
		}
	}

	jobSeen := map[string]bool{}
	jobs := []string{}
	for _, job := range horSortedJobs {
		jl := strings.ToLower(job)
		// Match singular or simple plural ("pilots", "mechanics", etc.)
		pattern := `\b` + regexp.QuoteMeta(jl) + `s?\b`
		if regexp.MustCompile(pattern).MatchString(lower) && !jobSeen[job] {
			jobSeen[job] = true
			jobs = append(jobs, job)
		}
	}

	termSeen := map[string]bool{}
	for _, t := range existingTerms {
		if _, ok := horTermGlossary[t]; ok {
			termSeen[t] = true
		}
	}
	textChecks := []struct {
		term string
		re   string
	}{
		{"neighbors", `\bneighbou?rs?\b`},
		{"common_neighbors", `\b(in common|common neighbou?r|shared?)\b`},
		{"connected", `\bconnected\b`},
		{"between", `\bbetween\b`},
		{"above_below", `\b(above|below)\b`},
		{"left_right", `\b(left|right)\b`},
		{"all", `\ball\b`},
		{"both", `\bboth\b`},
		{"edges", `\bedges?\b`},
		{"corners", `\bcorners?\b`},
		{"the_most", `\bthe most\b`},
		{"even_odd", `\b(even|odd)\b`},
		{"in_total", `\bin total\b`},
		{"more", `\bmore\b`},
		{"if_then", `\bif\b.+\bthen\b`},
	}
	for _, tc := range textChecks {
		if regexp.MustCompile(tc.re).MatchString(lower) {
			termSeen[tc.term] = true
		}
	}
	terms := make([]string, 0, len(termSeen))
	for t := range termSeen {
		terms = append(terms, t)
	}
	sort.Strings(terms)

	return HorClueRefs{Names: names, Jobs: jobs}, terms
}

// ValidateAndNormalizeHorPuzzle validates structure, names/jobs rules, clue truth,
// and exact logical solvability from starting_cell across all 2^20 assignments.
func ValidateAndNormalizeHorPuzzle(p *HorPuzzle) error {
	p.ID = strings.TrimSpace(p.ID)
	if p.ID == "" {
		p.ID = horNewPuzzleID()
	}
	p.Title = strings.TrimSpace(p.Title)
	p.Difficulty = strings.ToLower(strings.TrimSpace(p.Difficulty))
	if p.Difficulty != "easy" && p.Difficulty != "medium" && p.Difficulty != "hard" {
		return fmt.Errorf("difficulty must be easy, medium, or hard (got %q)", p.Difficulty)
	}
	p.StartingCell = strings.ToUpper(strings.TrimSpace(p.StartingCell))
	startIdx, ok := horPosToIndex(p.StartingCell)
	if !ok {
		return fmt.Errorf("starting_cell must be in A1..D5 (got %q)", p.StartingCell)
	}
	if len(p.Cells) != horCellCount {
		return fmt.Errorf("expected exactly %d cells, got %d", horCellCount, len(p.Cells))
	}

	// Sort cells canonically by row then col (A1..D5) after validating uniqueness.
	byIdx := make([]HorCell, horCellCount)
	seenPos := make([]bool, horCellCount)
	for _, rawCell := range p.Cells {
		pos := strings.ToUpper(strings.TrimSpace(rawCell.Pos))
		idx, ok := horPosToIndex(pos)
		if !ok {
			return fmt.Errorf("invalid cell position %q", rawCell.Pos)
		}
		if seenPos[idx] {
			return fmt.Errorf("duplicate cell position %s", pos)
		}
		seenPos[idx] = true

		nameCanon, ok := horNameSet[strings.ToLower(strings.TrimSpace(rawCell.Name))]
		if !ok {
			return fmt.Errorf("cell %s: name %q is not in the allowed names list", pos, rawCell.Name)
		}
		jobCanon, ok := horJobCanonical[strings.ToLower(strings.TrimSpace(rawCell.Job))]
		if !ok {
			return fmt.Errorf("cell %s: job %q is not in the allowed jobs list", pos, rawCell.Job)
		}
		role := strings.ToLower(strings.TrimSpace(rawCell.Role))
		if role != "human" && role != "robot" {
			return fmt.Errorf("cell %s: role must be human or robot (got %q)", pos, rawCell.Role)
		}
		clue := strings.TrimSpace(rawCell.Clue)
		if clue == "" {
			return fmt.Errorf("cell %s: clue cannot be empty", pos)
		}

		logic := rawCell.Logic
		if len(strings.TrimSpace(string(logic))) == 0 {
			logic = json.RawMessage("null")
		}

		byIdx[idx] = HorCell{
			Pos:   pos,
			Name:  nameCanon,
			Job:   jobCanon,
			Emoji: horAllowedJobs[jobCanon],
			Role:  role,
			Clue:  clue,
			Refs:  rawCell.Refs,
			Terms: rawCell.Terms,
			Logic: logic,
		}
	}

	// Enforce unique starting letters and strict alphabetical order across A1..D5.
	seenLetters := make(map[byte]string, horCellCount)
	for i := 0; i < horCellCount; i++ {
		name := byIdx[i].Name
		first := name[0]
		if prev, exists := seenLetters[first]; exists {
			return fmt.Errorf("cells must have unique starting letters: %q and %q share '%c'", prev, name, first)
		}
		seenLetters[first] = name
		if i > 0 && byIdx[i].Name <= byIdx[i-1].Name {
			return fmt.Errorf("names must be in strict alphabetical order from A1 to D5 (%s=%q precedes %s=%q)",
				byIdx[i-1].Pos, byIdx[i-1].Name, byIdx[i].Pos, byIdx[i].Name)
		}
	}

	p.Cells = byIdx

	// Build complete solution mask first.
	var solutionMask uint32
	for i := 0; i < horCellCount; i++ {
		if p.Cells[i].Role == "robot" {
			solutionMask |= 1 << i
		}
	}

	// Compile & verify all logic predicates against the complete solution mask.
	fns := make([]func(uint32) bool, horCellCount)
	for i := 0; i < horCellCount; i++ {
		fn, autoTerms, err := compileCellLogic(p.Cells[i].Logic, p.Cells, i)
		if err != nil {
			return fmt.Errorf("cell %s (%s): %w", p.Cells[i].Pos, p.Cells[i].Name, err)
		}
		if fn != nil && !fn(solutionMask) {
			return fmt.Errorf("cell %s (%s): clue logic is FALSE on the stated solution", p.Cells[i].Pos, p.Cells[i].Name)
		}
		fns[i] = fn

		autoRefs, mergedTerms := detectClueRefsAndTerms(p.Cells[i].Clue, p.Cells, append(p.Cells[i].Terms, autoTerms...))
		if len(p.Cells[i].Refs.Names) == 0 {
			p.Cells[i].Refs.Names = autoRefs.Names
		}
		if len(p.Cells[i].Refs.Jobs) == 0 {
			p.Cells[i].Refs.Jobs = autoRefs.Jobs
		}
		p.Cells[i].Terms = mergedTerms
	}

	// Simulate exact deduction from starting_cell across all 2^19 remaining assignments.
	revealed := uint32(1 << startIdx)
	startBit := solutionMask & (1 << startIdx)
	startFn := fns[startIdx]

	candidates := make([]uint32, 0, 1<<18)
	for m := uint32(0); m <= horAllMask; m++ {
		if (m & (1 << startIdx)) != startBit {
			continue
		}
		if startFn != nil && !startFn(m) {
			continue
		}
		candidates = append(candidates, m)
	}
	if len(candidates) == 0 {
		return fmt.Errorf("starting cell %s clue yields zero valid assignments", p.StartingCell)
	}

	steps := 0
	for revealed != horAllMask {
		var mustRobot uint32 = horAllMask
		var mustHuman uint32 = horAllMask
		for _, m := range candidates {
			mustRobot &= m
			mustHuman &= ^m & horAllMask
		}
		forced := (mustRobot | mustHuman) &^ revealed
		if forced == 0 {
			stuck := []string{}
			for i := 0; i < horCellCount; i++ {
				if (revealed & (1 << i)) == 0 {
					stuck = append(stuck, p.Cells[i].Pos)
				}
			}
			return fmt.Errorf("puzzle is not solvable without guessing after step %d (%d valid assignments remain; unrevealed: %s)",
				steps, len(candidates), strings.Join(stuck, ", "))
		}
		steps++
		newRevealed := forced
		revealed |= newRevealed

		// Collect new clue predicates and filter surviving candidates.
		var newFns []func(uint32) bool
		for i := 0; i < horCellCount; i++ {
			if (newRevealed&(1<<i)) != 0 && fns[i] != nil {
				newFns = append(newFns, fns[i])
			}
		}
		if len(newFns) > 0 {
			kept := candidates[:0]
			for _, m := range candidates {
				ok := true
				for _, fn := range newFns {
					if !fn(m) {
						ok = false
						break
					}
				}
				if ok {
					kept = append(kept, m)
				}
			}
			candidates = kept
			if len(candidates) == 0 {
				return fmt.Errorf("clues became contradictory at deduction step %d", steps)
			}
		}
	}

	p.DeductionSteps = steps
	return nil
}

func horComputeForced(p *HorPuzzle, revealedMask uint32, skipCellIdx int) (mustRobot, mustHuman uint32, fns []func(uint32) bool, err error) {
	fns = make([]func(uint32) bool, horCellCount)
	var activeFns []func(uint32) bool
	var knownBits uint32
	for i := 0; i < horCellCount; i++ {
		if (revealedMask & (1 << i)) == 0 {
			continue
		}
		if p.Cells[i].Role == "robot" {
			knownBits |= 1 << i
		}
		if i == skipCellIdx {
			continue
		}
		fn, _, err := compileCellLogic(p.Cells[i].Logic, p.Cells, i)
		if err != nil {
			return 0, 0, nil, err
		}
		fns[i] = fn
		if fn != nil {
			activeFns = append(activeFns, fn)
		}
	}

	// Iterate only over assignments for the unrevealed bits (huge speedup when > 0 revealed!).
	unrevealed := make([]int, 0, horCellCount)
	for i := 0; i < horCellCount; i++ {
		if (revealedMask & (1 << i)) == 0 {
			unrevealed = append(unrevealed, i)
		}
	}
	if len(unrevealed) == 0 {
		return knownBits, (^knownBits) & horAllMask, fns, nil
	}

	totalComb := uint32(1) << len(unrevealed)
	mustRobot = horAllMask
	mustHuman = horAllMask
	foundAny := false

	for comb := uint32(0); comb < totalComb; comb++ {
		m := knownBits
		for b, cellIdx := range unrevealed {
			if (comb & (1 << b)) != 0 {
				m |= 1 << cellIdx
			}
		}
		ok := true
		for _, fn := range activeFns {
			if !fn(m) {
				ok = false
				break
			}
		}
		if !ok {
			continue
		}
		foundAny = true
		mustRobot &= m
		mustHuman &= ^m & horAllMask
		// Early exit if no unrevealed cell remains forced.
		if ((mustRobot | mustHuman) &^ revealedMask) == 0 {
			break
		}
	}
	if !foundAny {
		return 0, 0, fns, errors.New("revealed clues have no consistent assignment")
	}
	return mustRobot, mustHuman, fns, nil
}

func horRevealedMask(p *HorPuzzle, revealedPositions []string) uint32 {
	var mask uint32
	if startIdx, ok := horPosToIndex(p.StartingCell); ok {
		mask |= 1 << startIdx
	}
	for _, pos := range revealedPositions {
		if idx, ok := horPosToIndex(strings.ToUpper(strings.TrimSpace(pos))); ok {
			mask |= 1 << idx
		}
	}
	return mask
}

// CheckHorGuess enforces Rule 25: only logically forced deductions are accepted.
func CheckHorGuess(p *HorPuzzle, revealedPositions []string, targetPos, guessRole string) (HorCheckResult, error) {
	tPos := strings.ToUpper(strings.TrimSpace(targetPos))
	tIdx, ok := horPosToIndex(tPos)
	if !ok {
		return HorCheckResult{}, fmt.Errorf("invalid target position %q", targetPos)
	}
	role := strings.ToLower(strings.TrimSpace(guessRole))
	if role != "human" && role != "robot" {
		return HorCheckResult{}, fmt.Errorf("guess must be human or robot (got %q)", guessRole)
	}

	revealedMask := horRevealedMask(p, revealedPositions)
	if (revealedMask & (1 << tIdx)) != 0 {
		return HorCheckResult{
			OK:      false,
			Reason:  "already_revealed",
			Message: p.Cells[tIdx].Name + " is already revealed.",
		}, nil
	}

	mustRobot, mustHuman, _, err := horComputeForced(p, revealedMask, -1)
	if err != nil {
		return HorCheckResult{}, err
	}

	bit := uint32(1 << tIdx)
	if (mustRobot&bit) == 0 && (mustHuman&bit) == 0 {
		return HorCheckResult{
			OK:      false,
			Reason:  "not_deducible",
			Message: "Not enough evidence yet to prove " + p.Cells[tIdx].Name + " is a human or robot.",
		}, nil
	}

	actual := "human"
	if (mustRobot & bit) != 0 {
		actual = "robot"
	}
	if role != actual {
		return HorCheckResult{
			OK:      false,
			Reason:  "wrong",
			Message: "Not quite — re-check the clues involving " + p.Cells[tIdx].Name + ".",
		}, nil
	}

	cell := p.Cells[tIdx]
	refs := cell.Refs
	pub := &HorPublicCell{
		Pos:      cell.Pos,
		Name:     cell.Name,
		Job:      cell.Job,
		Emoji:    cell.Emoji,
		Revealed: true,
		Role:     cell.Role,
		Clue:     cell.Clue,
		Refs:     &refs,
		Terms:    cell.Terms,
	}
	complete := (revealedMask | bit) == horAllMask
	msg := cell.Name + " is a " + cell.Role + "!"
	if complete {
		msg = "Solved! All 20 characters identified."
	}
	return HorCheckResult{
		OK:       true,
		Reason:   "correct",
		Message:  msg,
		Cell:     pub,
		Complete: complete,
	}, nil
}

// GetHorHint returns one currently deducible cell and the revealed clues needed for it.
func GetHorHint(p *HorPuzzle, revealedPositions []string) (HorHintResult, error) {
	revealedMask := horRevealedMask(p, revealedPositions)
	if revealedMask == horAllMask {
		return HorHintResult{OK: false, Message: "All characters are already revealed!"}, nil
	}

	mustRobot, mustHuman, _, err := horComputeForced(p, revealedMask, -1)
	if err != nil {
		return HorHintResult{}, err
	}
	forced := (mustRobot | mustHuman) &^ revealedMask
	if forced == 0 {
		return HorHintResult{OK: false, Message: "No forced deduction found from the current clues."}, nil
	}

	targetIdx := bits.TrailingZeros32(forced)
	targetCell := p.Cells[targetIdx]

	// Identify which revealed clues contribute to forcing targetIdx (skip-one check).
	sources := []string{}
	for i := 0; i < horCellCount; i++ {
		if (revealedMask & (1 << i)) == 0 {
			continue
		}
		trimmed := strings.TrimSpace(string(p.Cells[i].Logic))
		if trimmed == "" || trimmed == "null" {
			continue
		}
		mr, mh, _, err := horComputeForced(p, revealedMask, i)
		if err != nil {
			continue
		}
		if ((mr | mh) & (1 << targetIdx)) == 0 {
			sources = append(sources, p.Cells[i].Pos)
		}
	}

	msg := "Look closely at " + targetCell.Name + " (" + targetCell.Pos + ") — you have enough clues to decide."
	if len(sources) > 0 {
		msg = targetCell.Name + " (" + targetCell.Pos + ") can be deduced from: " + strings.Join(sources, ", ") + "."
	}
	return HorHintResult{
		OK:          true,
		Pos:         targetCell.Pos,
		Name:        targetCell.Name,
		ClueSources: sources,
		Message:     msg,
	}, nil
}
