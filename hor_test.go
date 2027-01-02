package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func buildValidHorTestPuzzle() HorPuzzle {
	// 20 strictly alphabetical distinct-initial names from horAllowedNames.
	names := []string{
		"Aaron", "Bella", "Caleb", "Daisy",
		"Ethan", "Faith", "Grace", "Henry",
		"Isaac", "Julia", "Kai", "Liam",
		"Mason", "Nora", "Oscar", "Paul",
		"Quinn", "Ryan", "Sarah", "Theo",
	}
	jobs := []string{
		"Pilot", "Pilot", "Mechanic", "Teacher",
		"Chef", "Doctor", "Nurse", "Artist",
		"Sailor", "Fisher", "Writer", "Actor",
		"Driver", "Judge", "Miner", "Mason",
		"Dancer", "Singer", "Coach", "Barista",
	}
	// Fix "Driver" -> "Taxi driver" (allowed job).
	jobs[12] = "Taxi driver"

	// Roles: Row 1 = R, H, R, H; Row 2 = H, H, H, R; Row 3 = R, R, H, H; Row 4 = H, R, H, H; Row 5 = R, R, R, R
	roles := []string{
		"robot", "human", "robot", "human",
		"human", "human", "human", "robot",
		"robot", "robot", "human", "human",
		"human", "robot", "human", "human",
		"robot", "robot", "robot", "robot",
	}
	positions := horGridPositions()
	cells := make([]HorCell, horCellCount)
	for i := 0; i < horCellCount; i++ {
		cells[i] = HorCell{
			Pos:   positions[i],
			Name:  names[i],
			Job:   jobs[i],
			Role:  roles[i],
			Clue:  "Nothing reliable to report.",
			Logic: json.RawMessage(`null`),
		}
	}

	// Design a clean, provably step-by-step solvable chain starting from A1 (Aaron, robot):
	// Wave 1 (from A1):
	// - All 4 in Row 5 are robots
	// - Row 1 has 2 robots, column C has 2 robots, etc.
	// - Specifically give A1 a compound clue forcing Row 5 (all 4 robots) and Row 2 = 1 robot (D2),
	//   plus Row 1,2,3,4 direct structural facts!
	cells[0].Clue = "All 4 characters in row 5 are robots, and both Pilots are not the same role."
	cells[0].Logic = json.RawMessage(`{
		"type": "and",
		"args": [
			{"type": "count", "set": {"type": "row", "row": 5}, "role": "robot", "op": "==", "value": 4},
			{"type": "count", "set": {"type": "job", "job": "Pilot"}, "role": "robot", "op": "==", "value": 1}
		]
	}`)
	// Wave 1 forces: Bella (B1)=human, Quinn (A5)=R, Ryan (B5)=R, Sarah (C5)=R, Theo (D5)=R.
	// B1 (Bella, human) reveals:
	cells[1].Clue = "Caleb and Isaac are both robots, and all 4 in row 1 contain 2 robots."
	cells[1].Logic = json.RawMessage(`{
		"type": "and",
		"args": [
			{"type": "is_role", "cell": "Caleb", "role": "robot"},
			{"type": "is_role", "cell": "Isaac", "role": "robot"},
			{"type": "count", "set": {"type": "row", "row": 1}, "role": "robot", "op": "==", "value": 2}
		]
	}`)
	// Wave 2 forces: C1 (Caleb)=R, D1 (Daisy)=H, A3 (Isaac)=R.
	// C1 (Caleb, robot) reveals:
	cells[2].Clue = "The only robot in row 2 is directly right of Grace."
	cells[2].Logic = json.RawMessage(`{
		"type": "and",
		"args": [
			{"type": "count", "set": {"type": "row", "row": 2}, "role": "robot", "op": "==", "value": 1},
			{"type": "count", "set": {"type": "directly_right", "cell": "Grace"}, "role": "robot", "op": "==", "value": 1}
		]
	}`)
	// Wave 3 forces: A2 (Ethan)=H, B2 (Faith)=H, C2 (Grace)=H, D2 (Henry)=R.
	// D2 (Henry, robot) reveals:
	cells[7].Clue = "Row 3 has 2 robots, and they are connected. Also, Julia is a robot."
	cells[7].Logic = json.RawMessage(`{
		"type": "and",
		"args": [
			{"type": "count", "set": {"type": "row", "row": 3}, "role": "robot", "op": "==", "value": 2},
			{"type": "connected", "set": {"type": "row", "row": 3}, "role": "robot", "min_count": 2},
			{"type": "is_role", "cell": "Julia", "role": "robot"}
		]
	}`)
	// Wave 4 forces: B3 (Julia)=R, C3 (Kai)=H, D3 (Liam)=H.
	// B3 (Julia, robot) reveals:
	cells[9].Clue = "Row 4 has exactly 1 robot, and it is Nora."
	cells[9].Logic = json.RawMessage(`{
		"type": "and",
		"args": [
			{"type": "count", "set": {"type": "row", "row": 4}, "role": "robot", "op": "==", "value": 1},
			{"type": "is_role", "cell": "Nora", "role": "robot"}
		]
	}`)
	// Wave 5 forces: A4 (Mason)=H, B4 (Nora)=R, C4 (Oscar)=H, D4 (Paul)=H.
	// Also test advanced AST predicates on dead-end/confirming clues:
	// D1 (Daisy, human) confirms column/row comparison:
	cells[3].Clue = "There are more robots in row 5 than in row 2."
	cells[3].Logic = json.RawMessage(`{
		"type": "compare_counts",
		"left_set": {"type": "row", "row": 5},
		"left_role": "robot",
		"op": ">",
		"right_set": {"type": "row", "row": 2},
		"right_role": "robot"
	}`)
	// A5 (Quinn, robot) confirms unique_most on row 5:
	cells[16].Clue = "Row 5 has the most robots."
	cells[16].Logic = json.RawMessage(`{
		"type": "unique_most",
		"groups": "rows",
		"target": 5,
		"role": "robot"
	}`)
	// B5 (Ryan, robot) confirms parity:
	cells[17].Clue = "Column A has an odd number of robots."
	cells[17].Logic = json.RawMessage(`{
		"type": "parity",
		"set": {"type": "col", "col": "A"},
		"role": "robot",
		"parity": "odd"
	}`)
	// C5 (Sarah, robot) confirms count_groups_matching:
	cells[18].Clue = "One row has exactly 4 robots."
	cells[18].Logic = json.RawMessage(`{
		"type": "count_groups_matching",
		"groups": "rows",
		"role": "robot",
		"op": "==",
		"value": 4,
		"match_op": "==",
		"match_value": 1
	}`)
	// D5 (Theo, robot) confirms count_cells_matching:
	cells[19].Clue = "1 Pilot has at least 1 robot neighbor."
	cells[19].Logic = json.RawMessage(`{
		"type": "count_cells_matching",
		"in": {"type": "job", "job": "Pilot"},
		"cell_role": "any",
		"pred": {"type": "count", "set": {"type": "neighbors", "cell": "$char"}, "role": "robot", "op": ">=", "value": 1},
		"op": "==",
		"value": 1
	}`)

	return HorPuzzle{
		ID:           "test-puzzle-1",
		Difficulty:   "medium",
		Title:        "Harbor Test",
		StartingCell: "A1",
		Cells:        cells,
	}
}

func TestHorSolverAndValidation(t *testing.T) {
	p := buildValidHorTestPuzzle()
	if err := ValidateAndNormalizeHorPuzzle(&p); err != nil {
		t.Fatalf("expected valid puzzle, got error: %v", err)
	}
	if p.DeductionSteps < 2 {
		t.Errorf("expected multiple deduction waves, got %d", p.DeductionSteps)
	}
	if p.Cells[0].Emoji != "🧑‍✈️" {
		t.Errorf("expected Pilot emoji, got %q", p.Cells[0].Emoji)
	}

	// Reject non-alphabetical order
	badOrder := buildValidHorTestPuzzle()
	badOrder.Cells[0].Name, badOrder.Cells[1].Name = badOrder.Cells[1].Name, badOrder.Cells[0].Name
	if err := ValidateAndNormalizeHorPuzzle(&badOrder); err == nil {
		t.Errorf("expected error for non-alphabetical names")
	}

	// Reject false clue logic
	badClue := buildValidHorTestPuzzle()
	badClue.Cells[0].Logic = json.RawMessage(`{"type": "is_role", "cell": "B1", "role": "robot"}`)
	if err := ValidateAndNormalizeHorPuzzle(&badClue); err == nil {
		t.Errorf("expected error for false clue")
	}

	// Reject unsolvable (guessing required) puzzle
	stuck := buildValidHorTestPuzzle()
	stuck.Cells[9].Logic = json.RawMessage(`null`)
	if err := ValidateAndNormalizeHorPuzzle(&stuck); err == nil {
		t.Errorf("expected error when puzzle requires guessing")
	}
}

func TestHorAPIFlow(t *testing.T) {
	store := newMemoryHorStore()
	h := newServerWithStore(defaultGames(), store)

	// Empty random returns 404
	reqEmpty := httptest.NewRequest(http.MethodGet, "/api/games/human-or-robot/puzzles/random", nil)
	recEmpty := httptest.NewRecorder()
	h.ServeHTTP(recEmpty, reqEmpty)
	if recEmpty.Code != http.StatusNotFound {
		t.Fatalf("empty random status = %d, want 404", recEmpty.Code)
	}

	// PUT valid puzzle
	p := buildValidHorTestPuzzle()
	raw, _ := json.Marshal(p)
	reqPut := httptest.NewRequest(http.MethodPut, "/api/games/human-or-robot/puzzles", bytes.NewReader(raw))
	recPut := httptest.NewRecorder()
	h.ServeHTTP(recPut, reqPut)
	if recPut.Code != http.StatusOK {
		t.Fatalf("PUT status = %d, body = %s", recPut.Code, recPut.Body.String())
	}

	// GET random puzzle must NOT leak role/clue of unrevealed cells
	reqRand := httptest.NewRequest(http.MethodGet, "/api/games/human-or-robot/puzzles/random?difficulty=medium", nil)
	recRand := httptest.NewRecorder()
	h.ServeHTTP(recRand, reqRand)
	if recRand.Code != http.StatusOK {
		t.Fatalf("GET random status = %d, body = %s", recRand.Code, recRand.Body.String())
	}
	var pub HorPublicPuzzle
	if err := json.Unmarshal(recRand.Body.Bytes(), &pub); err != nil {
		t.Fatalf("unmarshal public puzzle: %v", err)
	}
	if !pub.Cells[0].Revealed || pub.Cells[0].Role != "robot" {
		t.Errorf("expected starting cell A1 revealed as robot")
	}
	if pub.Cells[1].Revealed || pub.Cells[1].Role != "" || pub.Cells[1].Clue != "" {
		t.Errorf("expected unrevealed cell B1 to hide role and clue, got %+v", pub.Cells[1])
	}

	// Attempting to guess an unforced cell (C3) must be rejected by Rule 25!
	checkBody, _ := json.Marshal(map[string]any{
		"revealed": []string{"A1"},
		"target":   "C3",
		"guess":    "human",
	})
	reqUnforced := httptest.NewRequest(http.MethodPost, "/api/games/human-or-robot/puzzles/test-puzzle-1/check", bytes.NewReader(checkBody))
	recUnforced := httptest.NewRecorder()
	h.ServeHTTP(recUnforced, reqUnforced)
	var unforcedRes HorCheckResult
	_ = json.Unmarshal(recUnforced.Body.Bytes(), &unforcedRes)
	if unforcedRes.OK || unforcedRes.Reason != "not_deducible" {
		t.Errorf("expected not_deducible for C3, got %+v", unforcedRes)
	}

	// Guessing wrong on a forced cell (B1 is human) must return wrong without leaking role
	wrongBody, _ := json.Marshal(map[string]any{
		"revealed": []string{"A1"},
		"target":   "B1",
		"guess":    "robot",
	})
	reqWrong := httptest.NewRequest(http.MethodPost, "/api/games/human-or-robot/puzzles/test-puzzle-1/check", bytes.NewReader(wrongBody))
	recWrong := httptest.NewRecorder()
	h.ServeHTTP(recWrong, reqWrong)
	var wrongRes HorCheckResult
	_ = json.Unmarshal(recWrong.Body.Bytes(), &wrongRes)
	if wrongRes.OK || wrongRes.Reason != "wrong" || wrongRes.Cell != nil {
		t.Errorf("expected wrong without cell leak for B1, got %+v", wrongRes)
	}

	// Guessing right on forced cell B1 succeeds and reveals clue!
	okBody, _ := json.Marshal(map[string]any{
		"revealed": []string{"A1"},
		"target":   "B1",
		"guess":    "human",
	})
	reqOK := httptest.NewRequest(http.MethodPost, "/api/games/human-or-robot/puzzles/test-puzzle-1/check", bytes.NewReader(okBody))
	recOK := httptest.NewRecorder()
	h.ServeHTTP(recOK, reqOK)
	var okRes HorCheckResult
	_ = json.Unmarshal(recOK.Body.Bytes(), &okRes)
	if !okRes.OK || okRes.Cell == nil || okRes.Cell.Role != "human" || okRes.Cell.Clue == "" {
		t.Errorf("expected correct reveal for B1, got %+v", okRes)
	}

	// Hint endpoint identifies a forced cell and attributes A1 as source
	hintBody, _ := json.Marshal(map[string]any{"revealed": []string{"A1"}})
	reqHint := httptest.NewRequest(http.MethodPost, "/api/games/human-or-robot/puzzles/test-puzzle-1/hint", bytes.NewReader(hintBody))
	recHint := httptest.NewRecorder()
	h.ServeHTTP(recHint, reqHint)
	var hintRes HorHintResult
	_ = json.Unmarshal(recHint.Body.Bytes(), &hintRes)
	if !hintRes.OK || hintRes.Pos == "" || len(hintRes.ClueSources) == 0 {
		t.Errorf("expected valid hint with clue source, got %+v", hintRes)
	}
}
