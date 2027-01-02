# Human or Robot! — Puzzle Generation Prompt

Use this prompt with Anti-Gravity (or any LLM) to generate a valid JSON puzzle blob for:

```sh
PUT /api/games/human-or-robot/puzzles
```

The server validates every single rule mathematically across all `2^20` (1,048,576) assignments:
- Exact 20 cells (`A1`..`D5`) in order
- Names strictly from the allowed list below, **unique starting letters**, **strictly alphabetical** left-to-right, top-to-bottom (`A1 < B1 < C1 < D1 < A2 < ... < D5`)
- Jobs & emojis strictly from the allowed list below
- Every non-null `logic` predicate evaluates to `true` on the stated solution
- Starting from `starting_cell`, every single remaining cell is **logically forced** step-by-step with **zero guessing** (no contradictions, no ambiguity)

---

## Prompt

Return **ONLY** a raw JSON object (no markdown fences, no commentary) representing one solvable **Human or Robot!** puzzle with difficulty `{{DIFFICULTY}}`.

### Grid & Selection Rules
- Grid is 5 rows (`1`–`5`) × 4 columns (`A`–`D`): positions in order are `A1, B1, C1, D1, A2, B2, C2, D2, A3, B3, C3, D3, A4, B4, C4, D4, A5, B5, C5, D5`.
- Randomly omit **6 letters** from A–Z. Pick **1 name** per remaining 20 letters from the allowed Names list. Place them in **strict alphabetical order** from `A1` to `D5`.
- Assign each character a Job (and matching Emoji) from the allowed Jobs list. Jobs may repeat (in fact, having 2–4 characters share a job makes clues much more fun!).
- Assign each character a `role`: `"human"` or `"robot"` (roughly balanced, e.g., 8–12 robots).
- Pick one `starting_cell` (e.g., `"C4"`). The starting card is revealed immediately at the start of the game and MUST start a chain of pure logical deductions that reveals all 20 cells without ever guessing.
- Some cells (3–6 dead-ends) may be playful puns or flavor text referencing their name/role with `"logic": null`.
- Make sure the clues are witty, varied, and follow the exact definitions below (never copy example text directly).

### Puzzle Rules (Always True)
1. Everyone is either `"human"` or `"robot"`. Everyone speaks the truth, even robots.
2. Professions do not determine role unless clues prove it.
3. Neighbors include diagonals (up to 8 neighbors).
4. `between` excludes both endpoints.
5. `connected` means orthogonal adjacency (up/down/left/right) **strictly within the referenced set**. One person alone counts as connected.
6. `above`/`below` = anywhere in same column; `left`/`right` = anywhere in same row; `directly_*` = immediate orthogonal neighbor.
7. `"All"` always implies at least 1 exists. `"Both"` means exactly 2.
8. `"Common neighbors"` / `"share"` exclude both endpoints themselves.
9. `"In total"` sums across all referenced groups (one group may have 0).
10. `"Corners"` = `A1, D1, A5, D5`. `"Edges"` = the 14 perimeter cells including corners.
11. `"The most"` means **uniquely** the most (no ties).
12. Even = `0, 2, 4, ...`; Odd = `1, 3, 5, ...`.
13. `"More"` does not require the lesser group to have at least 1.
14. `"If A then B"` means logical implication (`!A || B`), NOT biconditional.
15. Every clue MUST match its `logic` AST exactly and be `true` on the puzzle's solution.

### Output JSON Schema
```json
{
  "difficulty": "{{DIFFICULTY}}",
  "title": "Short evocative title",
  "starting_cell": "C4",
  "cells": [
    {
      "pos": "A1",
      "name": "Aaron",
      "job": "Pilot",
      "emoji": "🧑‍✈️",
      "role": "robot",
      "clue": "Natural-language clue text here (no coordinates in parentheses).",
      "logic": null
    }
  ]
}
```
(`refs` and `terms` are optional — the server auto-detects referenced names, jobs, and glossary terms if omitted.)

### Supported `logic` Predicate Types
- `{"type": "is_role", "cell": "C3", "role": "robot"|"human"}`
- `{"type": "count", "set": <Set>, "role": "robot"|"human"|"any", "op": "=="|"!="|"<"|"<="|">"|">=", "value": 2}`
- `{"type": "parity", "set": <Set>, "role": "robot"|"human", "parity": "even"|"odd"}`
- `{"type": "compare_counts", "left_set": <Set>, "left_role": "robot"|"human", "op": ">", "right_set": <Set>, "right_role": "robot"|"human"}`
- `{"type": "connected", "set": <Set>, "role": "robot"|"human", "min_count": 1}` (use `"min_count": 2` for "Both")
- `{"type": "unique_most", "groups": "rows"|"cols"|"cells", "target": 1|"B"|"C3", "role": "robot"|"human"}`
- `{"type": "count_cells_matching", "in": <Set>, "cell_role": "any"|"robot"|"human", "pred": <Pred using "$char">, "op": "==", "value": 3}`
- `{"type": "count_groups_matching", "groups": "rows"|"cols", "role": "robot"|"human", "op": "==", "value": 4, "match_op": "==", "match_value": 1}`
- Combinators:
  - `{"type": "and", "args": [<Pred>, ...]}`
  - `{"type": "or", "args": [<Pred>, ...]}`
  - `{"type": "not", "arg": <Pred>}`
  - `{"type": "implies", "if": <Pred>, "then": <Pred>}`

### Supported `<Set>` Types
Cell references accept `"A1".."D5"`, character names, `"self"`, or `"$char"` (inside `count_cells_matching`).
- `{"type": "all"}`, `{"type": "edges"}`, `{"type": "corners"}`, `{"type": "interior"}`
- `{"type": "row", "row": 1..5}`, `{"type": "col", "col": "A".."D"}`, `{"type": "job", "job": "Mechanic"}`
- `{"type": "cell", "cell": "C3"}`
- `{"type": "neighbors", "cell": "self"}`
- `{"type": "common_neighbors", "cell_a": "Nicole", "cell_b": "Wade"}`
- `{"type": "above"|"below"|"left"|"right"|"directly_above"|"directly_below"|"directly_left"|"directly_right", "cell": "C1"}`
- `{"type": "between", "cell_a": "A1", "cell_b": "D1"}` (same row, col, or diagonal)
- `{"type": "intersect"|"union", "sets": [<Set>, ...]}` (or `"a"`, `"b"`)
- `{"type": "diff", "a": <Set>, "b": <Set>}`

### Allowed Names (pick 20 with distinct starting letters, sorted A–Z)
Aaron, Abigail, Adam, Ava, Benjamin, Bella, Brandon, Brooke, Caleb, Chloe, Cameron, Claire, Daniel, Daisy, David, Dylan, Ethan, Ella, Emily, Evan, Finn, Faith, Felix, Freya, Gabriel, Grace, George, Georgia, Henry, Hannah, Hugo, Hazel, Isaac, Isabella, Ian, Ivy, Jack, Julia, James, Jasmine, Kai, Katherine, Kevin, Kimberly, Liam, Lily, Lucas, Lucy, Mason, Mia, Michael, Maya, Noah, Nora, Nathan, Natalie, Oliver, Olivia, Oscar, Owen, Paul, Penelope, Peter, Piper, Quinn, Queenie, Quentin, Quincy, Ryan, Ruby, Robert, Ruth, Samuel, Sophie, Sebastian, Sarah, Thomas, Taylor, Theo, Tessa, Ulysses, Uma, Uri, Ursula, Victor, Victoria, Vincent, Violet, William, Willow, Wyatt, Wendy, Xavier, Xena, Xander, Ximena, Yusuf, Yasmin, Yuri, Yvonne, Zachary, Zoe, Zane, Zara

### Allowed Jobs (Name → Emoji)
Doctor 🧑‍⚕️, Nurse 👩‍⚕️, Teacher 👩‍🏫, Student 🧑‍🎓, Police officer 👮, Firefighter 🧑‍🚒, Construction worker 👷, Farmer 🧑‍🌾, Chef 🧑‍🍳, Artist 🧑‍🎨, Singer 🧑‍🎤, Pilot 🧑‍✈️, Astronaut 🧑‍🚀, Judge 🧑‍⚖️, Detective 🕵️, Scientist 🧑‍🔬, Technologist 🧑‍💻, Mechanic 🧑‍🔧, Welder 🧑‍🏭, Office worker 🧑‍💼, Businessperson 🧑‍💼, Librarian 📚, Writer ✍️, Photographer 📷, Filmmaker 🎬, Musician 🎸, Dancer 💃, Actor 🎭, Athlete 🏃, Coach 🧑‍🏫, Lifeguard 🛟, Sailor ⚓, Fisher 🎣, Gardener 🧑‍🌾, Veterinarian 🐾, Dentist 🦷, Pharmacist 💊, Delivery driver 🚚, Truck driver 🚛, Taxi driver 🚕, Train operator 🚆, Bus driver 🚌, Barista ☕, Waiter 🍝, Hairdresser 💇, Cleaner 🧹, Miner ⛏️, Mason 🧱

### Difficulty Guidelines
- `easy`: Direct, clear single-step deductions (mostly `count`, `is_role`, `parity`, `neighbors`).
- `medium`: Mix of `common_neighbors`, `connected`, `compare_counts`, `between`, and 2–3 clue combinations.
- `hard`: Rich multi-step logic chains including `count_cells_matching`, `count_groups_matching`, `unique_most`, `implies`, and subtle dead-end flavor clues.
