(function () {
  "use strict";

  var STATE_KEY = "arcade-2048-state";
  var BEST_KEY = "arcade-2048-best";
  var SIZE = 4;
  var SLIDE_MS = 110;

  /* ---- Core 2048 logic ---- */
  function emptyGrid() {
    return [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0]
    ];
  }

  function cloneGrid(grid) {
    return grid.map(function (row) { return row.slice(); });
  }

  function emptyCells(grid) {
    var list = [];
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        if (grid[r][c] === 0) list.push({ r: r, c: c });
      }
    }
    return list;
  }

  function randomTileValue() {
    return Math.random() < 0.9 ? 2 : 4;
  }

  function spawnRandomTile(grid) {
    var cells = emptyCells(grid);
    if (cells.length === 0) return null;
    var pick = cells[Math.floor(Math.random() * cells.length)];
    var value = randomTileValue();
    grid[pick.r][pick.c] = value;
    return { r: pick.r, c: pick.c, value: value };
  }

  function hasMovesAvailable(grid) {
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        var v = grid[r][c];
        if (v === 0) return true;
        if (r + 1 < SIZE && grid[r + 1][c] === v) return true;
        if (c + 1 < SIZE && grid[r][c + 1] === v) return true;
      }
    }
    return false;
  }

  function hasTileValue(grid, target) {
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        if (grid[r][c] >= target) return true;
      }
    }
    return false;
  }

  function highestTile(grid) {
    var best = 0;
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        if (grid[r][c] > best) best = grid[r][c];
      }
    }
    return best;
  }

  // Returns coordinates of the 4 lines ordered from leading edge to trailing edge.
  function buildLines(dir) {
    var lines = [];
    for (var i = 0; i < SIZE; i++) {
      var line = [];
      for (var j = 0; j < SIZE; j++) {
        if (dir === "left") line.push({ r: i, c: j });
        else if (dir === "right") line.push({ r: i, c: SIZE - 1 - j });
        else if (dir === "up") line.push({ r: j, c: i });
        else line.push({ r: SIZE - 1 - j, c: i }); // down
      }
      lines.push(line);
    }
    return lines;
  }

  /* Applies a directional slide/merge without spawning a new tile.
     Returns { grid, moved, scoreGain, slidingTiles, mergedTiles }. */
  function applyMove(grid, dir) {
    var next = emptyGrid();
    var moved = false;
    var scoreGain = 0;
    var slidingTiles = [];
    var mergedTiles = [];
    var lines = buildLines(dir);

    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      var items = [];
      for (var k = 0; k < SIZE; k++) {
        var pos = line[k];
        var val = grid[pos.r][pos.c];
        if (val !== 0) items.push({ r: pos.r, c: pos.c, value: val });
      }

      var write = 0;
      for (var i = 0; i < items.length; i++) {
        var cur = items[i];
        var dest = line[write];
        if (i + 1 < items.length && items[i + 1].value === cur.value) {
          var partner = items[i + 1];
          var mergedVal = cur.value * 2;
          next[dest.r][dest.c] = mergedVal;
          scoreGain += mergedVal;
          moved = true;

          slidingTiles.push({
            fromR: cur.r, fromC: cur.c,
            toR: dest.r, toC: dest.c,
            value: cur.value, mergedSource: true
          });
          slidingTiles.push({
            fromR: partner.r, fromC: partner.c,
            toR: dest.r, toC: dest.c,
            value: partner.value, mergedSource: true
          });
          mergedTiles.push({ r: dest.r, c: dest.c, value: mergedVal });
          i++; // skip merged partner
        } else {
          next[dest.r][dest.c] = cur.value;
          if (cur.r !== dest.r || cur.c !== dest.c) moved = true;
          slidingTiles.push({
            fromR: cur.r, fromC: cur.c,
            toR: dest.r, toC: dest.c,
            value: cur.value, mergedSource: false
          });
        }
        write++;
      }
    }

    return {
      grid: next,
      moved: moved,
      scoreGain: scoreGain,
      slidingTiles: slidingTiles,
      mergedTiles: mergedTiles
    };
  }

  /* ---- Allow Node VM verification without DOM ---- */
  if (typeof document === "undefined") return;

  /* ---- DOM refs ---- */
  var boardEl = document.getElementById("g2048-board");
  var tilesEl = document.getElementById("g2048-tiles");
  var scoreEl = document.getElementById("g2048-score");
  var scoreAddEl = document.getElementById("g2048-score-add");
  var bestEl = document.getElementById("g2048-best");
  var newGameBtn = document.getElementById("g2048-new-game");
  var overlayEl = document.getElementById("g2048-overlay");
  var overlayTitleEl = document.getElementById("g2048-overlay-title");
  var overlayDetailEl = document.getElementById("g2048-overlay-detail");
  var keepGoingBtn = document.getElementById("g2048-keep-going");
  var tryAgainBtn = document.getElementById("g2048-try-again");

  var rulesBtn = document.getElementById("g2048-rules-btn");
  var rulesModalEl = document.getElementById("g2048-rules-modal");
  var rulesCloseBtn = document.getElementById("g2048-rules-close");
  var rulesDoneBtn = document.getElementById("g2048-rules-done");

  if (!boardEl || !tilesEl || !newGameBtn) return;

  /* ---- Persistence ---- */
  function loadBest() {
    try {
      var raw = localStorage.getItem(BEST_KEY);
      var parsed = raw !== null ? parseInt(raw, 10) : 0;
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    } catch (e) {
      return 0;
    }
  }

  function saveBest(val) {
    try {
      localStorage.setItem(BEST_KEY, String(val));
    } catch (e) {}
  }

  function isValidPowerOfTwoOrZero(v) {
    if (!Number.isInteger(v) || v < 0) return false;
    if (v === 0) return true;
    return v >= 2 && (v & (v - 1)) === 0;
  }

  function freshState() {
    var grid = emptyGrid();
    spawnRandomTile(grid);
    spawnRandomTile(grid);
    return {
      v: 1,
      grid: grid,
      score: 0,
      won: false,
      keepPlaying: false,
      over: false
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STATE_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || d.v !== 1 || !Array.isArray(d.grid) || d.grid.length !== SIZE) return null;
      var valid = d.grid.every(function (row) {
        return Array.isArray(row) && row.length === SIZE && row.every(isValidPowerOfTwoOrZero);
      });
      if (!valid) return null;
      var grid = cloneGrid(d.grid);
      var score = Number.isInteger(d.score) && d.score >= 0 ? d.score : 0;
      var won = Boolean(d.won) || hasTileValue(grid, 2048);
      var keepPlaying = Boolean(d.keepPlaying);
      var over = !hasMovesAvailable(grid);
      return {
        v: 1,
        grid: grid,
        score: score,
        won: won,
        keepPlaying: keepPlaying,
        over: over
      };
    } catch (e) {
      return null;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  var state = loadState() || freshState();
  var bestScore = Math.max(loadBest(), state.score);
  saveBest(bestScore);

  var animTimer = null;
  var resetArmedTimer = null;
  var boardMetrics = null;
  var touchStart = null;
  var pointerDown = null;

  var reducedMotionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  /* ---- Geometry & tile rendering ---- */
  function measureBoard() {
    var styles = window.getComputedStyle(boardEl);
    var pad = parseFloat(styles.getPropertyValue("--g2048-pad")) || 12;
    var gap = parseFloat(styles.getPropertyValue("--g2048-gap")) || 12;
    var innerW = Math.max(0, tilesEl.clientWidth || (boardEl.clientWidth - pad * 2));
    var cellSize = (innerW - gap * (SIZE - 1)) / SIZE;
    return { gap: gap, cellSize: cellSize };
  }

  function tileFontSize(value, cellSize) {
    if (value >= 16384) return Math.round(cellSize * 0.25);
    if (value >= 1024) return Math.round(cellSize * 0.30);
    if (value >= 128) return Math.round(cellSize * 0.37);
    return Math.round(cellSize * 0.45);
  }

  function tileClass(value) {
    return value > 2048 ? "tile-super" : "tile-" + value;
  }

  function tileTransform(r, c, m) {
    var x = c * (m.cellSize + m.gap);
    var y = r * (m.cellSize + m.gap);
    return "translate3d(" + x.toFixed(2) + "px, " + y.toFixed(2) + "px, 0)";
  }

  function createTileEl(r, c, value, extraClass, m) {
    var tile = document.createElement("div");
    tile.className = "g2048-tile " + tileClass(value) + (extraClass ? " " + extraClass : "");
    tile.style.width = m.cellSize + "px";
    tile.style.height = m.cellSize + "px";
    tile.style.transform = tileTransform(r, c, m);

    var inner = document.createElement("div");
    inner.className = "g2048-tile-inner";
    inner.style.fontSize = tileFontSize(value, m.cellSize) + "px";
    inner.textContent = String(value);

    tile.appendChild(inner);
    return tile;
  }

  function renderStaticBoard(mergedKeys, spawnedKey) {
    boardMetrics = measureBoard();
    var m = boardMetrics;
    tilesEl.innerHTML = "";

    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        var val = state.grid[r][c];
        if (val === 0) continue;
        var key = r + "," + c;
        var extra = "";
        if (mergedKeys && mergedKeys[key]) extra = "is-merged";
        else if (spawnedKey === key) extra = "is-new";
        tilesEl.appendChild(createTileEl(r, c, val, extra, m));
      }
    }
  }

  function renderAnimatedMove(result, spawned) {
    if (animTimer) {
      clearTimeout(animTimer);
      animTimer = null;
    }

    var mergedKeys = {};
    for (var mi = 0; mi < result.mergedTiles.length; mi++) {
      var mt = result.mergedTiles[mi];
      mergedKeys[mt.r + "," + mt.c] = true;
    }
    var spawnedKey = spawned ? (spawned.r + "," + spawned.c) : null;

    if (prefersReducedMotion()) {
      renderStaticBoard(null, null);
      return;
    }

    boardMetrics = measureBoard();
    var m = boardMetrics;
    tilesEl.innerHTML = "";

    var els = [];
    for (var i = 0; i < result.slidingTiles.length; i++) {
      var st = result.slidingTiles[i];
      var el = createTileEl(
        st.fromR,
        st.fromC,
        st.value,
        st.mergedSource ? "is-merged-source" : "",
        m
      );
      tilesEl.appendChild(el);
      els.push({ el: el, toR: st.toR, toC: st.toC });
    }

    // Commit starting positions before triggering slide transitions.
    void tilesEl.offsetWidth;

    for (var j = 0; j < els.length; j++) {
      els[j].el.style.transform = tileTransform(els[j].toR, els[j].toC, m);
    }

    // Append merged & newly spawned tiles right on top with pop/appear animations.
    for (var k = 0; k < result.mergedTiles.length; k++) {
      var merged = result.mergedTiles[k];
      tilesEl.appendChild(createTileEl(merged.r, merged.c, merged.value, "is-merged", m));
    }
    if (spawned) {
      tilesEl.appendChild(createTileEl(spawned.r, spawned.c, spawned.value, "is-new", m));
    }

    animTimer = setTimeout(function () {
      animTimer = null;
      renderStaticBoard(null, null);
    }, SLIDE_MS + 180);
    void mergedKeys;
    void spawnedKey;
  }

  function showScorePopup(gain) {
    if (!scoreAddEl || gain <= 0) return;
    scoreAddEl.classList.remove("is-active");
    void scoreAddEl.offsetWidth;
    scoreAddEl.textContent = "+" + gain;
    scoreAddEl.classList.add("is-active");
  }

  function renderHud() {
    if (scoreEl) scoreEl.textContent = String(state.score);
    if (bestEl) bestEl.textContent = String(bestScore);

    var showWin = state.won && !state.keepPlaying && !state.over;
    var showOver = state.over;

    if (!overlayEl) return;
    if (showWin) {
      overlayEl.hidden = false;
      overlayEl.classList.add("is-win");
      if (overlayTitleEl) overlayTitleEl.textContent = "You win!";
      if (overlayDetailEl) overlayDetailEl.textContent = "Score: " + state.score;
      if (keepGoingBtn) keepGoingBtn.hidden = false;
    } else if (showOver) {
      overlayEl.hidden = false;
      overlayEl.classList.remove("is-win");
      if (overlayTitleEl) overlayTitleEl.textContent = "Game over!";
      if (overlayDetailEl) {
        overlayDetailEl.textContent = "Score: " + state.score + " \u2022 High tile: " + highestTile(state.grid);
      }
      if (keepGoingBtn) keepGoingBtn.hidden = true;
    } else {
      overlayEl.hidden = true;
      overlayEl.classList.remove("is-win");
    }
  }

  /* ---- Actions ---- */
  function disarmReset() {
    if (resetArmedTimer) {
      clearTimeout(resetArmedTimer);
      resetArmedTimer = null;
    }
    newGameBtn.classList.remove("is-confirm");
    newGameBtn.textContent = "New game";
  }

  function startNewGame() {
    if (animTimer) {
      clearTimeout(animTimer);
      animTimer = null;
    }
    disarmReset();
    state = freshState();
    saveState();
    renderHud();
    renderStaticBoard(null, null);
  }

  function handleNewGameClick() {
    var inProgress = !state.over && state.score > 0;
    if (!inProgress || newGameBtn.classList.contains("is-confirm")) {
      startNewGame();
      return;
    }
    newGameBtn.classList.add("is-confirm");
    newGameBtn.textContent = "Tap again";
    resetArmedTimer = setTimeout(disarmReset, 3500);
  }

  function handleKeepGoing() {
    state.keepPlaying = true;
    saveState();
    renderHud();
  }

  function move(dir) {
    if (rulesModalEl && !rulesModalEl.hidden) return;
    if (state.over || (state.won && !state.keepPlaying)) return;

    var result = applyMove(state.grid, dir);
    if (!result.moved) return;

    disarmReset();
    state.grid = result.grid;
    state.score += result.scoreGain;
    if (state.score > bestScore) {
      bestScore = state.score;
      saveBest(bestScore);
    }

    var spawned = spawnRandomTile(state.grid);
    if (!state.won && hasTileValue(state.grid, 2048)) {
      state.won = true;
    }
    if (!hasMovesAvailable(state.grid)) {
      state.over = true;
    }

    saveState();
    renderHud();
    if (result.scoreGain > 0) showScorePopup(result.scoreGain);
    renderAnimatedMove(result, spawned);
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

  /* ---- Input handling ---- */
  var KEY_TO_DIR = {
    ArrowLeft: "left",
    ArrowRight: "right",
    ArrowUp: "up",
    ArrowDown: "down",
    a: "left",
    A: "left",
    d: "right",
    D: "right",
    w: "up",
    W: "up",
    s: "down",
    S: "down"
  };

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeRulesModal();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    var dir = KEY_TO_DIR[e.key];
    if (!dir) return;
    e.preventDefault();
    move(dir);
  });

  function handleSwipeDelta(dx, dy) {
    var threshold = 24;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return;
    if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? "right" : "left");
    else move(dy > 0 ? "down" : "up");
  }

  boardEl.addEventListener("touchstart", function (e) {
    if (e.touches.length !== 1) return;
    touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });

  boardEl.addEventListener("touchmove", function (e) {
    if (touchStart) e.preventDefault();
  }, { passive: false });

  boardEl.addEventListener("touchend", function (e) {
    if (!touchStart || e.changedTouches.length !== 1) {
      touchStart = null;
      return;
    }
    var end = e.changedTouches[0];
    handleSwipeDelta(end.clientX - touchStart.x, end.clientY - touchStart.y);
    touchStart = null;
  }, { passive: true });

  // Pointer drag support for desktop mouse/trackpad testing & play
  boardEl.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "touch") return;
    pointerDown = { x: e.clientX, y: e.clientY };
  });

  window.addEventListener("pointerup", function (e) {
    if (!pointerDown || e.pointerType === "touch") return;
    handleSwipeDelta(e.clientX - pointerDown.x, e.clientY - pointerDown.y);
    pointerDown = null;
  });

  newGameBtn.addEventListener("click", handleNewGameClick);
  if (tryAgainBtn) tryAgainBtn.addEventListener("click", startNewGame);
  if (keepGoingBtn) keepGoingBtn.addEventListener("click", handleKeepGoing);

  if (rulesBtn) rulesBtn.addEventListener("click", openRulesModal);
  if (rulesCloseBtn) rulesCloseBtn.addEventListener("click", closeRulesModal);
  if (rulesDoneBtn) rulesDoneBtn.addEventListener("click", closeRulesModal);
  if (rulesModalEl) {
    rulesModalEl.addEventListener("click", function (e) {
      if (e.target === rulesModalEl) closeRulesModal();
    });
  }

  if (typeof window.ResizeObserver === "function") {
    var ro = new window.ResizeObserver(function () {
      if (animTimer) {
        clearTimeout(animTimer);
        animTimer = null;
      }
      renderStaticBoard(null, null);
    });
    ro.observe(boardEl);
  } else {
    window.addEventListener("resize", function () {
      renderStaticBoard(null, null);
    });
  }

  renderHud();
  renderStaticBoard(null, null);
})();
