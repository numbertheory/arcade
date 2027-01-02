(function () {
  "use strict";

  var STATS_KEY = "arcade-sea-battle-stats";
  var SIZE = 10;
  var TOTAL_CELLS = SIZE * SIZE;

  var SHOT_NONE = 0;
  var SHOT_MISS = 1;
  var SHOT_HIT = 2;
  var SHOT_SUNK = 3;

  var FLEET_DEF = [
    { id: "carrier", name: "Carrier", len: 5 },
    { id: "battleship", name: "Battleship", len: 4 },
    { id: "cruiser", name: "Cruiser", len: 3 },
    { id: "submarine", name: "Submarine", len: 3 },
    { id: "destroyer", name: "Destroyer", len: 2 }
  ];

  var COLS_LABEL = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
  var CPU_DELAY_MS = 420;

  /* ---- Pure helpers ---- */
  function idxOf(r, c) {
    return r * SIZE + c;
  }

  function coordLabel(idx) {
    var r = Math.floor(idx / SIZE);
    var c = idx % SIZE;
    return COLS_LABEL[c] + String(r + 1);
  }

  function createEmptyBoard() {
    return {
      shipAt: new Int8Array(TOTAL_CELLS).fill(-1), // index into fleet array, -1 empty
      shots: new Uint8Array(TOTAL_CELLS),          // SHOT_NONE/MISS/HIT/SUNK
      fleet: FLEET_DEF.map(function (d) {
        return { id: d.id, name: d.name, len: d.len, cells: [], hits: 0, sunk: false };
      })
    };
  }

  function shipCells(r, c, len, horiz) {
    var cells = [];
    for (var i = 0; i < len; i++) {
      var nr = horiz ? r : r + i;
      var nc = horiz ? c + i : c;
      if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) return null;
      cells.push(idxOf(nr, nc));
    }
    return cells;
  }

  function canPlaceShip(board, shipIdx, r, c, horiz) {
    var ship = board.fleet[shipIdx];
    var cells = shipCells(r, c, ship.len, horiz);
    if (!cells) return false;
    for (var i = 0; i < cells.length; i++) {
      var occ = board.shipAt[cells[i]];
      if (occ !== -1 && occ !== shipIdx) return false;
    }
    return true;
  }

  function removeShip(board, shipIdx) {
    var ship = board.fleet[shipIdx];
    for (var i = 0; i < ship.cells.length; i++) {
      if (board.shipAt[ship.cells[i]] === shipIdx) {
        board.shipAt[ship.cells[i]] = -1;
      }
    }
    ship.cells = [];
    ship.hits = 0;
    ship.sunk = false;
  }

  function placeShip(board, shipIdx, r, c, horiz) {
    if (!canPlaceShip(board, shipIdx, r, c, horiz)) return false;
    removeShip(board, shipIdx);
    var ship = board.fleet[shipIdx];
    var cells = shipCells(r, c, ship.len, horiz);
    ship.cells = cells;
    for (var i = 0; i < cells.length; i++) {
      board.shipAt[cells[i]] = shipIdx;
    }
    return true;
  }

  function randomizeFleet(board) {
    for (var s = 0; s < board.fleet.length; s++) removeShip(board, s);
    for (var i = 0; i < board.fleet.length; i++) {
      var placed = false;
      for (var attempt = 0; attempt < 200; attempt++) {
        var horiz = Math.random() < 0.5;
        var len = board.fleet[i].len;
        var maxR = horiz ? SIZE : SIZE - len + 1;
        var maxC = horiz ? SIZE - len + 1 : SIZE;
        var r = Math.floor(Math.random() * maxR);
        var c = Math.floor(Math.random() * maxC);
        if (placeShip(board, i, r, c, horiz)) {
          placed = true;
          break;
        }
      }
      if (!placed) {
        // Fallback deterministic placement
        outer:
        for (var rr = 0; rr < SIZE; rr++) {
          for (var cc = 0; cc < SIZE; cc++) {
            if (placeShip(board, i, rr, cc, true) || placeShip(board, i, rr, cc, false)) {
              break outer;
            }
          }
        }
      }
    }
  }

  function allShipsPlaced(board) {
    return board.fleet.every(function (s) { return s.cells.length === s.len; });
  }

  function shipsAliveCount(board) {
    var count = 0;
    for (var i = 0; i < board.fleet.length; i++) {
      if (!board.fleet[i].sunk) count++;
    }
    return count;
  }

  function fireShot(board, idx) {
    if (board.shots[idx] !== SHOT_NONE) return null;
    var sIdx = board.shipAt[idx];
    if (sIdx === -1) {
      board.shots[idx] = SHOT_MISS;
      return { idx: idx, result: "miss", ship: null };
    }
    var ship = board.fleet[sIdx];
    board.shots[idx] = SHOT_HIT;
    ship.hits++;
    if (ship.hits >= ship.len) {
      ship.sunk = true;
      for (var i = 0; i < ship.cells.length; i++) {
        board.shots[ship.cells[i]] = SHOT_SUNK;
      }
      return { idx: idx, result: "sunk", ship: ship };
    }
    return { idx: idx, result: "hit", ship: ship };
  }

  /* ---- Hunt-and-Target Probability-Density CPU AI ---- */
  function chooseCpuShot(shots, fleet) {
    var remainingLens = [];
    for (var i = 0; i < fleet.length; i++) {
      if (!fleet[i].sunk) remainingLens.push(fleet[i].len);
    }

    var hasUnsunkHits = false;
    for (var h = 0; h < TOTAL_CELLS; h++) {
      if (shots[h] === SHOT_HIT) {
        hasUnsunkHits = true;
        break;
      }
    }

    var weights = new Float64Array(TOTAL_CELLS);

    for (var li = 0; li < remainingLens.length; li++) {
      var len = remainingLens[li];

      // Horizontal spans
      for (var r = 0; r < SIZE; r++) {
        for (var c = 0; c <= SIZE - len; c++) {
          var valid = true;
          var hitOverlap = 0;
          for (var k = 0; k < len; k++) {
            var idx = r * SIZE + (c + k);
            var st = shots[idx];
            if (st === SHOT_MISS || st === SHOT_SUNK) {
              valid = false;
              break;
            }
            if (st === SHOT_HIT) hitOverlap++;
          }
          if (!valid) continue;
          if (hasUnsunkHits && hitOverlap === 0) continue;

          var bonus = hasUnsunkHits ? (1 + hitOverlap * hitOverlap * 6) : 1;
          for (var k2 = 0; k2 < len; k2++) {
            var idx2 = r * SIZE + (c + k2);
            if (shots[idx2] === SHOT_NONE) weights[idx2] += bonus;
          }
        }
      }

      // Vertical spans
      for (var r2 = 0; r2 <= SIZE - len; r2++) {
        for (var c2 = 0; c2 < SIZE; c2++) {
          var validV = true;
          var hitOverlapV = 0;
          for (var kv = 0; kv < len; kv++) {
            var idxV = (r2 + kv) * SIZE + c2;
            var stV = shots[idxV];
            if (stV === SHOT_MISS || stV === SHOT_SUNK) {
              validV = false;
              break;
            }
            if (stV === SHOT_HIT) hitOverlapV++;
          }
          if (!validV) continue;
          if (hasUnsunkHits && hitOverlapV === 0) continue;

          var bonusV = hasUnsunkHits ? (1 + hitOverlapV * hitOverlapV * 6) : 1;
          for (var kv2 = 0; kv2 < len; kv2++) {
            var idxV2 = (r2 + kv2) * SIZE + c2;
            if (shots[idxV2] === SHOT_NONE) weights[idxV2] += bonusV;
          }
        }
      }
    }

    var bestScore = -1;
    var bestCells = [];
    for (var j = 0; j < TOTAL_CELLS; j++) {
      if (shots[j] !== SHOT_NONE) continue;
      if (weights[j] > bestScore) {
        bestScore = weights[j];
        bestCells = [j];
      } else if (weights[j] === bestScore) {
        bestCells.push(j);
      }
    }

    if (bestCells.length === 0) {
      for (var f = 0; f < TOTAL_CELLS; f++) {
        if (shots[f] === SHOT_NONE) return f;
      }
      return -1;
    }
    return bestCells[Math.floor(Math.random() * bestCells.length)];
  }

  /* ---- Allow Node VM verification without DOM ---- */
  if (typeof document === "undefined") return;

  /* ---- DOM refs ---- */
  var pageEl = document.getElementById("sb-page");
  var playerBoardEl = document.getElementById("sb-player-board");
  var enemyBoardEl = document.getElementById("sb-enemy-board");
  var enemyVeilEl = document.getElementById("sb-enemy-veil");
  var dockEl = document.getElementById("sb-dock");
  var setupBarEl = document.getElementById("sb-setup-bar");
  var rotateBtn = document.getElementById("sb-rotate");
  var randomBtn = document.getElementById("sb-random");
  var clearBtn = document.getElementById("sb-clear");
  var startBtn = document.getElementById("sb-start");
  var newGameBtn = document.getElementById("sb-new-game");
  var playAgainBtn = document.getElementById("sb-play-again");

  var phaseEl = document.getElementById("sb-phase");
  var enemyLeftEl = document.getElementById("sb-enemy-left");
  var playerLeftEl = document.getElementById("sb-player-left");
  var recordEl = document.getElementById("sb-record");
  var statusEl = document.getElementById("sb-status");
  var enemyMetaEl = document.getElementById("sb-enemy-meta");
  var playerMetaEl = document.getElementById("sb-player-meta");
  var enemyFleetEl = document.getElementById("sb-enemy-fleet");
  var playerFleetEl = document.getElementById("sb-player-fleet");
  var endbarEl = document.getElementById("sb-endbar");
  var endbarTitleEl = document.getElementById("sb-endbar-title");
  var endbarDetailEl = document.getElementById("sb-endbar-detail");

  var rulesBtn = document.getElementById("sb-rules-btn");
  var rulesModalEl = document.getElementById("sb-rules-modal");
  var rulesCloseBtn = document.getElementById("sb-rules-close");
  var rulesDoneBtn = document.getElementById("sb-rules-done");

  if (!playerBoardEl || !enemyBoardEl || !dockEl) return;

  /* ---- Persistence ---- */
  function loadStats() {
    try {
      var raw = localStorage.getItem(STATS_KEY);
      if (!raw) return { wins: 0, losses: 0 };
      var d = JSON.parse(raw);
      return {
        wins: Number.isInteger(d.wins) && d.wins >= 0 ? d.wins : 0,
        losses: Number.isInteger(d.losses) && d.losses >= 0 ? d.losses : 0
      };
    } catch (e) {
      return { wins: 0, losses: 0 };
    }
  }

  function saveStats() {
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    } catch (e) {}
  }

  var stats = loadStats();
  var phase = "setup"; // "setup" | "player" | "cpu" | "win" | "lose"
  var playerBoard = createEmptyBoard();
  var enemyBoard = createEmptyBoard();
  var selectedShipIdx = 0;
  var horiz = true;
  var hoverIdx = -1;
  var playerShots = 0;
  var playerHits = 0;
  var cpuShots = 0;
  var cpuTimer = null;
  var resetArmedTimer = null;
  var statusText = "Place your fleet on the grid, or tap Randomize.";
  var statusTone = ""; // "" | "is-hit" | "is-win"

  var playerCellEls = new Array(TOTAL_CELLS);
  var enemyCellEls = new Array(TOTAL_CELLS);

  /* ---- Build 11x11 grids once ---- */
  function buildGrid(container, cellStore, isEnemy) {
    container.innerHTML = "";
    // Top-left corner spacer
    var corner = document.createElement("div");
    corner.className = "sb-coord";
    corner.setAttribute("aria-hidden", "true");
    container.appendChild(corner);

    for (var col = 0; col < SIZE; col++) {
      var ch = document.createElement("div");
      ch.className = "sb-coord";
      ch.textContent = COLS_LABEL[col];
      ch.setAttribute("aria-hidden", "true");
      container.appendChild(ch);
    }

    for (var r = 0; r < SIZE; r++) {
      var rh = document.createElement("div");
      rh.className = "sb-coord";
      rh.textContent = String(r + 1);
      rh.setAttribute("aria-hidden", "true");
      container.appendChild(rh);

      for (var c = 0; c < SIZE; c++) {
        var idx = idxOf(r, c);
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sb-cell";
        btn.setAttribute("role", "gridcell");
        btn.dataset.idx = String(idx);
        (function (cellIdx) {
          if (isEnemy) {
            btn.addEventListener("click", function () { handleEnemyClick(cellIdx); });
          } else {
            btn.addEventListener("click", function () { handlePlayerClick(cellIdx); });
            btn.addEventListener("mouseenter", function () {
              if (phase !== "setup") return;
              hoverIdx = cellIdx;
              renderPlayerPreview();
            });
          }
        })(idx);
        container.appendChild(btn);
        cellStore[idx] = btn;
      }
    }

    if (!isEnemy) {
      container.addEventListener("mouseleave", function () {
        hoverIdx = -1;
        renderPlayerPreview();
      });
    }
  }

  function disarmReset() {
    if (resetArmedTimer) {
      clearTimeout(resetArmedTimer);
      resetArmedTimer = null;
    }
    if (newGameBtn) {
      newGameBtn.classList.remove("is-confirm");
      newGameBtn.textContent = "New game";
    }
  }

  function clearCpuTimer() {
    if (cpuTimer) {
      clearTimeout(cpuTimer);
      cpuTimer = null;
    }
  }

  function selectNextUnplaced() {
    for (var i = 0; i < playerBoard.fleet.length; i++) {
      if (playerBoard.fleet[i].cells.length === 0) {
        selectedShipIdx = i;
        return;
      }
    }
    selectedShipIdx = -1;
  }

  /* ---- Setup interactions ---- */
  function handlePlayerClick(idx) {
    if (phase !== "setup") return;
    disarmReset();
    var r = Math.floor(idx / SIZE);
    var c = idx % SIZE;

    // If clicking an already-placed ship (and either nothing selected or clicking that ship), pick it up.
    var occ = playerBoard.shipAt[idx];
    if (selectedShipIdx === -1 && occ !== -1) {
      selectedShipIdx = occ;
      removeShip(playerBoard, occ);
      statusText = "Reposition " + playerBoard.fleet[occ].name + " (" + playerBoard.fleet[occ].len + ").";
      statusTone = "";
      render();
      return;
    }
    if (selectedShipIdx !== -1) {
      if (placeShip(playerBoard, selectedShipIdx, r, c, horiz)) {
        var placedName = playerBoard.fleet[selectedShipIdx].name;
        selectNextUnplaced();
        if (allShipsPlaced(playerBoard)) {
          statusText = "All ships placed! Tap Start battle when ready.";
        } else {
          statusText = placedName + " placed. Place your " + playerBoard.fleet[selectedShipIdx].name + ".";
        }
        statusTone = "";
        render();
        return;
      }
      if (occ !== -1) {
        selectedShipIdx = occ;
        removeShip(playerBoard, occ);
        statusText = "Picked up " + playerBoard.fleet[occ].name + ". Tap a clear spot to place.";
        statusTone = "";
        render();
        return;
      }
      statusText = "Can't place " + playerBoard.fleet[selectedShipIdx].name + " there.";
      statusTone = "is-hit";
      render();
    }
  }

  function handleRotate() {
    if (phase !== "setup") return;
    horiz = !horiz;
    render();
  }

  function handleRandomize() {
    if (phase !== "setup") return;
    disarmReset();
    randomizeFleet(playerBoard);
    selectedShipIdx = -1;
    statusText = "Fleet randomized! Tap a ship to adjust, or Start battle.";
    statusTone = "";
    render();
  }

  function handleClear() {
    if (phase !== "setup") return;
    disarmReset();
    playerBoard = createEmptyBoard();
    selectedShipIdx = 0;
    statusText = "Board cleared. Place your Carrier (5).";
    statusTone = "";
    render();
  }

  function handleStartBattle() {
    if (phase !== "setup" || !allShipsPlaced(playerBoard)) return;
    disarmReset();
    randomizeFleet(enemyBoard);
    phase = "player";
    selectedShipIdx = -1;
    hoverIdx = -1;
    playerShots = 0;
    playerHits = 0;
    cpuShots = 0;
    statusText = "Battle started! Tap a square in Enemy Waters to fire.";
    statusTone = "";
    render();
  }

  /* ---- Battle interactions ---- */
  function handleEnemyClick(idx) {
    if (phase !== "player") return;
    disarmReset();
    if (enemyBoard.shots[idx] !== SHOT_NONE) return;

    var res = fireShot(enemyBoard, idx);
    if (!res) return;
    playerShots++;
    if (res.result !== "miss") playerHits++;

    var coord = coordLabel(idx);
    if (res.result === "sunk") {
      statusText = "Direct hit at " + coord + " \u2014 Enemy " + res.ship.name + " sunk!";
      statusTone = "is-win";
    } else if (res.result === "hit") {
      statusText = "Hit at " + coord + "!";
      statusTone = "is-hit";
    } else {
      statusText = "Miss at " + coord + ".";
      statusTone = "";
    }

    if (shipsAliveCount(enemyBoard) === 0) {
      phase = "win";
      stats.wins++;
      saveStats();
      render();
      return;
    }

    phase = "cpu";
    render();

    cpuTimer = setTimeout(function () {
      cpuTimer = null;
      if (phase !== "cpu") return;
      var targetIdx = chooseCpuShot(playerBoard.shots, playerBoard.fleet);
      if (targetIdx === -1) return;

      var cRes = fireShot(playerBoard, targetIdx);
      cpuShots++;
      var cCoord = coordLabel(targetIdx);

      if (cRes.result === "sunk") {
        statusText = "CPU sunk your " + cRes.ship.name + " at " + cCoord + "!";
        statusTone = "is-hit";
      } else if (cRes.result === "hit") {
        statusText = "CPU hit your ship at " + cCoord + "!";
        statusTone = "is-hit";
      } else {
        statusText = "CPU missed at " + cCoord + ". Your turn!";
        statusTone = "";
      }

      if (shipsAliveCount(playerBoard) === 0) {
        phase = "lose";
        stats.losses++;
        saveStats();
        render();
        return;
      }

      phase = "player";
      render();
    }, CPU_DELAY_MS);
  }

  function resetGame() {
    clearCpuTimer();
    disarmReset();
    phase = "setup";
    playerBoard = createEmptyBoard();
    enemyBoard = createEmptyBoard();
    selectedShipIdx = 0;
    hoverIdx = -1;
    playerShots = 0;
    playerHits = 0;
    cpuShots = 0;
    statusText = "Place your fleet on the grid, or tap Randomize.";
    statusTone = "";
    render();
  }

  function handleNewGameClick() {
    var inBattle = phase === "player" || phase === "cpu";
    if (!inBattle || newGameBtn.classList.contains("is-confirm")) {
      resetGame();
      return;
    }
    newGameBtn.classList.add("is-confirm");
    newGameBtn.textContent = "Tap again";
    resetArmedTimer = setTimeout(disarmReset, 3500);
  }

  /* ---- Rules modal ---- */
  function openRulesModal() {
    if (!rulesModalEl) return;
    rulesModalEl.hidden = false;
    if (rulesCloseBtn) rulesCloseBtn.focus();
  }

  function closeRulesModal() {
    if (!rulesModalEl || rulesModalEl.hidden) return;
    rulesModalEl.hidden = true;
    if (rulesBtn) rulesBtn.focus();
  }

  /* ---- Render ---- */
  function renderDock() {
    dockEl.innerHTML = "";
    playerBoard.fleet.forEach(function (ship, i) {
      var btn = document.createElement("button");
      var isPlaced = ship.cells.length === ship.len;
      btn.type = "button";
      btn.className = "sb-ship-btn" +
        (isPlaced ? " is-placed" : "") +
        (i === selectedShipIdx ? " is-selected" : "");
      btn.setAttribute("aria-pressed", i === selectedShipIdx ? "true" : "false");

      var nameSpan = document.createElement("span");
      nameSpan.textContent = ship.name;
      btn.appendChild(nameSpan);

      var pips = document.createElement("span");
      pips.className = "sb-ship-pips";
      pips.setAttribute("aria-hidden", "true");
      for (var p = 0; p < ship.len; p++) {
        var pip = document.createElement("span");
        pip.className = "sb-ship-pip";
        pips.appendChild(pip);
      }
      btn.appendChild(pips);

      btn.addEventListener("click", function () {
        if (phase !== "setup") return;
        if (isPlaced) {
          removeShip(playerBoard, i);
          selectedShipIdx = i;
          statusText = "Picked up " + ship.name + " (" + ship.len + "). Place it on your grid.";
        } else {
          selectedShipIdx = i;
          statusText = "Placing " + ship.name + " (" + ship.len + ").";
        }
        statusTone = "";
        render();
      });

      dockEl.appendChild(btn);
    });
  }

  function renderFleetPills(container, board) {
    container.innerHTML = "";
    board.fleet.forEach(function (ship) {
      var pill = document.createElement("span");
      pill.className = "sb-pill" + (ship.sunk ? " is-sunk" : "");
      pill.textContent = ship.name + " " + ship.len;
      container.appendChild(pill);
    });
  }

  function renderPlayerPreview() {
    for (var i = 0; i < TOTAL_CELLS; i++) {
      playerCellEls[i].classList.remove("is-preview-ok", "is-preview-bad");
    }
    if (phase !== "setup" || selectedShipIdx === -1 || hoverIdx === -1) return;
    var r = Math.floor(hoverIdx / SIZE);
    var c = hoverIdx % SIZE;
    var ship = playerBoard.fleet[selectedShipIdx];
    var ok = canPlaceShip(playerBoard, selectedShipIdx, r, c, horiz);
    for (var k = 0; k < ship.len; k++) {
      var nr = horiz ? r : r + k;
      var nc = horiz ? c + k : c;
      if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE) {
        playerCellEls[idxOf(nr, nc)].classList.add(ok ? "is-preview-ok" : "is-preview-bad");
      }
    }
  }

  function render() {
    var isSetup = phase === "setup";
    var isOver = phase === "win" || phase === "lose";

    if (pageEl) {
      pageEl.classList.toggle("is-setup", isSetup);
    }
    if (setupBarEl) setupBarEl.hidden = !isSetup;
    if (enemyVeilEl) enemyVeilEl.hidden = !isSetup;
    if (rotateBtn) rotateBtn.textContent = "Rotate: " + (horiz ? "Horizontal" : "Vertical");
    if (startBtn) startBtn.disabled = !allShipsPlaced(playerBoard);

    if (phaseEl) {
      if (isSetup) phaseEl.textContent = "Setup";
      else if (phase === "player") phaseEl.textContent = "Your turn";
      else if (phase === "cpu") phaseEl.textContent = "CPU turn";
      else phaseEl.textContent = "Done";
    }
    if (enemyLeftEl) enemyLeftEl.textContent = shipsAliveCount(enemyBoard) + " / 5";
    if (playerLeftEl) playerLeftEl.textContent = shipsAliveCount(playerBoard) + " / 5";
    if (recordEl) recordEl.textContent = stats.wins + "-" + stats.losses;

    if (statusEl) {
      statusEl.textContent = statusText;
      statusEl.className = "sb-status" + (statusTone ? " " + statusTone : "");
    }

    if (enemyMetaEl) {
      enemyMetaEl.textContent = playerShots + (playerShots === 1 ? " shot" : " shots");
    }
    if (playerMetaEl) {
      if (isSetup) {
        var placedCount = playerBoard.fleet.filter(function (s) { return s.cells.length === s.len; }).length;
        playerMetaEl.textContent = placedCount + " / 5 placed";
      } else {
        playerMetaEl.textContent = cpuShots + (cpuShots === 1 ? " shot" : " shots");
      }
    }

    if (endbarEl) {
      if (isOver) {
        endbarEl.hidden = false;
        endbarEl.className = "sb-endbar " + (phase === "win" ? "is-win" : "is-lose");
        var acc = playerShots > 0 ? Math.round((playerHits / playerShots) * 100) : 0;
        if (endbarTitleEl) endbarTitleEl.textContent = phase === "win" ? "Victory!" : "Defeat";
        if (endbarDetailEl) {
          endbarDetailEl.textContent = phase === "win"
            ? "You sank all 5 enemy ships in " + playerShots + " shots (" + acc + "% accuracy)."
            : "The CPU sank your fleet in " + cpuShots + " shots (" + acc + "% accuracy).";
        }
      } else {
        endbarEl.hidden = true;
      }
    }

    renderDock();
    renderFleetPills(enemyFleetEl, enemyBoard);
    renderFleetPills(playerFleetEl, playerBoard);

    // Render Enemy Waters
    for (var ei = 0; ei < TOTAL_CELLS; ei++) {
      var eBtn = enemyCellEls[ei];
      var eShot = enemyBoard.shots[ei];
      var eHasShip = enemyBoard.shipAt[ei] !== -1;
      var eCls = "sb-cell";
      var eLabel = "Enemy " + coordLabel(ei);

      if (eShot === SHOT_SUNK) {
        eCls += " is-sunk";
        eLabel += ", sunk ship";
      } else if (eShot === SHOT_HIT) {
        eCls += " is-hit";
        eLabel += ", hit";
      } else if (eShot === SHOT_MISS) {
        eCls += " is-miss";
        eLabel += ", miss";
      } else if (isOver && eHasShip) {
        eCls += " is-enemy-reveal";
        eLabel += ", unhit enemy ship";
      } else if (phase === "player") {
        eCls += " is-targetable";
        eLabel += ", water, click to fire";
      }

      eBtn.className = eCls;
      eBtn.setAttribute("aria-label", eLabel);
    }

    // Render Your Fleet
    for (var pi = 0; pi < TOTAL_CELLS; pi++) {
      var pBtn = playerCellEls[pi];
      var pShot = playerBoard.shots[pi];
      var pHasShip = playerBoard.shipAt[pi] !== -1;
      var pCls = "sb-cell";
      var pLabel = "Your " + coordLabel(pi);

      if (pHasShip) {
        pCls += " is-ship";
        pLabel += ", " + playerBoard.fleet[playerBoard.shipAt[pi]].name;
      }
      if (pShot === SHOT_SUNK) {
        pCls += " is-sunk";
        pLabel += ", sunk";
      } else if (pShot === SHOT_HIT) {
        pCls += " is-hit";
        pLabel += ", hit";
      } else if (pShot === SHOT_MISS) {
        pCls += " is-miss";
        pLabel += ", miss";
      }
      if (isSetup) pCls += " is-placeable";

      pBtn.className = pCls;
      pBtn.setAttribute("aria-label", pLabel);
    }

    renderPlayerPreview();
  }

  /* ---- Events ---- */
  if (rotateBtn) rotateBtn.addEventListener("click", handleRotate);
  if (randomBtn) randomBtn.addEventListener("click", handleRandomize);
  if (clearBtn) clearBtn.addEventListener("click", handleClear);
  if (startBtn) startBtn.addEventListener("click", handleStartBattle);
  if (newGameBtn) newGameBtn.addEventListener("click", handleNewGameClick);
  if (playAgainBtn) playAgainBtn.addEventListener("click", resetGame);

  if (rulesBtn) rulesBtn.addEventListener("click", openRulesModal);
  if (rulesCloseBtn) rulesCloseBtn.addEventListener("click", closeRulesModal);
  if (rulesDoneBtn) rulesDoneBtn.addEventListener("click", closeRulesModal);
  if (rulesModalEl) {
    rulesModalEl.addEventListener("click", function (e) {
      if (e.target === rulesModalEl) closeRulesModal();
    });
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeRulesModal();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (rulesModalEl && !rulesModalEl.hidden) return;
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if ((e.key === "r" || e.key === "R") && phase === "setup") {
      handleRotate();
    }
  });

  buildGrid(enemyBoardEl, enemyCellEls, true);
  buildGrid(playerBoardEl, playerCellEls, false);
  render();
})();
