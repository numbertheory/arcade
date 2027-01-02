(function () {
  "use strict";

  var PREFS_KEY = "arcade-minesweeper-prefs";
  var BEST_KEY = "arcade-minesweeper-best";

  var PRESETS = {
    small: { cols: 9, rows: 9, mines: 10, label: "Small" },
    medium: { cols: 16, rows: 16, mines: 40, label: "Medium" },
    large: { cols: 30, rows: 16, mines: 99, label: "Large" }
  };

  var FLAG_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M6.5 20V4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' +
    '<path d="M6.5 4.8l11.5 4.3-11.5 4.3z" fill="currentColor"/>' +
    "</svg>";

  var MINE_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<g stroke="currentColor" stroke-width="2.2" stroke-linecap="round">' +
    '<line x1="12" y1="3" x2="12" y2="21"/>' +
    '<line x1="3" y1="12" x2="21" y2="12"/>' +
    '<line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/>' +
    '<line x1="18.4" y1="5.6" x2="5.6" y2="18.4"/>' +
    "</g>" +
    '<circle cx="12" cy="12" r="5.6" fill="currentColor"/>' +
    '<circle cx="10.2" cy="10.2" r="1.4" fill="#ffffff" opacity="0.48"/>' +
    "</svg>";

  var WRONG_FLAG_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M7 19V5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.55"/>' +
    '<path d="M7 5.5l9.5 3.6L7 12.7z" fill="currentColor" opacity="0.45"/>' +
    '<path d="M5 5l14 14M19 5L5 19" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' +
    "</svg>";

  /* ---- Pure game engine helpers ---- */
  function clampCustom(cols, rows, mines) {
    var c = Math.max(5, Math.min(32, Math.floor(Number(cols) || 12)));
    var r = Math.max(5, Math.min(24, Math.floor(Number(rows) || 12)));
    var maxMines = Math.max(1, c * r - 9);
    var m = Math.max(1, Math.min(maxMines, Math.floor(Number(mines) || 20)));
    return { cols: c, rows: r, mines: m };
  }

  function createGame(cols, rows, mines) {
    var total = cols * rows;
    return {
      cols: cols,
      rows: rows,
      mines: Math.min(mines, Math.max(1, total - 1)),
      mineMap: new Uint8Array(total),   // 1 = mine
      adj: new Uint8Array(total),       // 0..8 adjacent mines
      revealed: new Uint8Array(total),  // 1 = revealed
      flagged: new Uint8Array(total),   // 1 = flagged
      placed: false,
      status: "ready", // "ready" | "playing" | "win" | "lose"
      hitIndex: -1,
      revealedCount: 0,
      flagCount: 0
    };
  }

  function neighborsOf(idx, cols, rows) {
    var r = Math.floor(idx / cols);
    var c = idx - r * cols;
    var out = [];
    for (var dr = -1; dr <= 1; dr++) {
      var nr = r + dr;
      if (nr < 0 || nr >= rows) continue;
      for (var dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        var nc = c + dc;
        if (nc < 0 || nc >= cols) continue;
        out.push(nr * cols + nc);
      }
    }
    return out;
  }

  function placeMines(game, safeIdx) {
    var cols = game.cols;
    var rows = game.rows;
    var total = cols * rows;
    var safeSet = new Uint8Array(total);
    safeSet[safeIdx] = 1;
    var neigh = neighborsOf(safeIdx, cols, rows);

    // Exclude the 8 neighbors around the first click whenever enough cells remain.
    if (total - (1 + neigh.length) >= game.mines) {
      for (var i = 0; i < neigh.length; i++) safeSet[neigh[i]] = 1;
    }

    var pool = [];
    for (var p = 0; p < total; p++) {
      if (!safeSet[p]) pool.push(p);
    }

    // Fisher-Yates shuffle partial for uniform random placement.
    for (var m = 0; m < game.mines; m++) {
      var j = m + Math.floor(Math.random() * (pool.length - m));
      var tmp = pool[m];
      pool[m] = pool[j];
      pool[j] = tmp;
      game.mineMap[pool[m]] = 1;
    }

    for (var idx = 0; idx < total; idx++) {
      if (game.mineMap[idx]) continue;
      var ns = neighborsOf(idx, cols, rows);
      var cnt = 0;
      for (var k = 0; k < ns.length; k++) {
        if (game.mineMap[ns[k]]) cnt++;
      }
      game.adj[idx] = cnt;
    }
    game.placed = true;
  }

  function revealIndices(game, startIdx) {
    var changed = [];
    if (game.status === "win" || game.status === "lose") return changed;
    if (game.revealed[startIdx] || game.flagged[startIdx]) return changed;

    if (!game.placed) {
      placeMines(game, startIdx);
      game.status = "playing";
    }

    if (game.mineMap[startIdx]) {
      game.status = "lose";
      game.hitIndex = startIdx;
      game.revealed[startIdx] = 1;
      changed.push(startIdx);
      return changed;
    }

    // Iterative flood fill
    var stack = [startIdx];
    while (stack.length > 0) {
      var cur = stack.pop();
      if (game.revealed[cur] || game.flagged[cur] || game.mineMap[cur]) continue;
      game.revealed[cur] = 1;
      game.revealedCount++;
      changed.push(cur);

      if (game.adj[cur] === 0) {
        var ns = neighborsOf(cur, game.cols, game.rows);
        for (var i = 0; i < ns.length; i++) {
          var n = ns[i];
          if (!game.revealed[n] && !game.flagged[n]) stack.push(n);
        }
      }
    }

    var safeTotal = game.cols * game.rows - game.mines;
    if (game.revealedCount >= safeTotal) {
      game.status = "win";
      // Auto-flag all remaining unflagged mines on victory.
      var total = game.cols * game.rows;
      for (var m = 0; m < total; m++) {
        if (game.mineMap[m] && !game.flagged[m]) {
          game.flagged[m] = 1;
          game.flagCount++;
          changed.push(m);
        }
      }
    }
    return changed;
  }

  function toggleFlagAt(game, idx) {
    if (game.status === "win" || game.status === "lose") return false;
    if (game.revealed[idx]) return false;
    if (game.flagged[idx]) {
      game.flagged[idx] = 0;
      game.flagCount--;
    } else {
      game.flagged[idx] = 1;
      game.flagCount++;
    }
    return true;
  }

  function chordAt(game, idx) {
    var changed = [];
    if (game.status !== "playing" || !game.revealed[idx]) return changed;
    var need = game.adj[idx];
    if (need === 0) return changed;

    var ns = neighborsOf(idx, game.cols, game.rows);
    var flags = 0;
    for (var i = 0; i < ns.length; i++) {
      if (game.flagged[ns[i]]) flags++;
    }
    if (flags !== need) return changed;

    for (var j = 0; j < ns.length; j++) {
      var n = ns[j];
      if (game.revealed[n] || game.flagged[n]) continue;
      var sub = revealIndices(game, n);
      for (var k = 0; k < sub.length; k++) changed.push(sub[k]);
      if (game.status === "lose" || game.status === "win") break;
    }
    return changed;
  }

  function formatTime(secs) {
    var s = Math.max(0, Math.floor(secs));
    var mins = Math.floor(s / 60);
    var rem = s % 60;
    return mins + ":" + (rem < 10 ? "0" + rem : String(rem));
  }

  /* ---- Allow Node VM verification without DOM ---- */
  if (typeof document === "undefined") return;

  /* ---- DOM refs ---- */
  var boardEl = document.getElementById("ms-board");
  var minesLeftEl = document.getElementById("ms-mines-left");
  var timerEl = document.getElementById("ms-timer");
  var bestEl = document.getElementById("ms-best");
  var statusEl = document.getElementById("ms-status");
  var newGameBtn = document.getElementById("ms-new-game");
  var playAgainBtn = document.getElementById("ms-play-again");
  var modeDigBtn = document.getElementById("ms-mode-dig");
  var modeFlagBtn = document.getElementById("ms-mode-flag");
  var sizeBtns = Array.prototype.slice.call(document.querySelectorAll(".ms-size-btn"));
  var customForm = document.getElementById("ms-custom-form");
  var customW = document.getElementById("ms-custom-w");
  var customH = document.getElementById("ms-custom-h");
  var customM = document.getElementById("ms-custom-m");
  var customMetaEl = document.getElementById("ms-custom-meta");
  var endbarEl = document.getElementById("ms-endbar");
  var endbarTitleEl = document.getElementById("ms-endbar-title");
  var endbarDetailEl = document.getElementById("ms-endbar-detail");

  var rulesBtn = document.getElementById("ms-rules-btn");
  var rulesModalEl = document.getElementById("ms-rules-modal");
  var rulesCloseBtn = document.getElementById("ms-rules-close");
  var rulesDoneBtn = document.getElementById("ms-rules-done");

  if (!boardEl || !newGameBtn || !modeDigBtn || !modeFlagBtn) return;

  /* ---- Persistence ---- */
  function loadPrefs() {
    var fallback = { preset: "small", custom: { cols: 12, rows: 12, mines: 20 } };
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return fallback;
      var d = JSON.parse(raw);
      var preset = (d.preset === "small" || d.preset === "medium" || d.preset === "large" || d.preset === "custom")
        ? d.preset
        : "small";
      var custom = d.custom ? clampCustom(d.custom.cols, d.custom.rows, d.custom.mines) : fallback.custom;
      return { preset: preset, custom: custom };
    } catch (e) {
      return fallback;
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (e) {}
  }

  function loadBest() {
    try {
      var raw = localStorage.getItem(BEST_KEY);
      if (!raw) return {};
      var d = JSON.parse(raw);
      return d && typeof d === "object" ? d : {};
    } catch (e) {
      return {};
    }
  }

  function saveBest() {
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify(bestTimes));
    } catch (e) {}
  }

  var prefs = loadPrefs();
  var bestTimes = loadBest();
  var mode = "dig"; // "dig" | "flag"
  var game = null;
  var tileEls = [];
  var timerId = null;
  var startTs = 0;
  var elapsedSecs = 0;
  var longPressTimer = null;
  var longPressTriggered = false;
  var touchOrigin = null;

  function activeConfig() {
    if (prefs.preset === "custom") return prefs.custom;
    return PRESETS[prefs.preset] || PRESETS.small;
  }

  function bestKey() {
    if (prefs.preset !== "custom") return prefs.preset;
    return "custom:" + prefs.custom.cols + "x" + prefs.custom.rows + "x" + prefs.custom.mines;
  }

  /* ---- Timer ---- */
  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function startTimer() {
    stopTimer();
    startTs = Date.now();
    timerId = setInterval(function () {
      elapsedSecs = Math.floor((Date.now() - startTs) / 1000);
      if (timerEl) timerEl.textContent = formatTime(elapsedSecs);
    }, 250);
  }

  /* ---- Responsive tile sizing ---- */
  function computeCellSize(cols) {
    var vw = window.innerWidth || 390;
    var gap = cols >= 20 ? 3 : 4;
    if (vw <= 560) {
      // Account for container (32px) + stage (22px) + board (16px) + border/safety (8px) = 78px.
      var availMobile = Math.max(220, vw - 78);
      var fit = Math.floor((availMobile - gap * (cols - 1)) / cols);
      // Keep tiles comfortably tappable on wide boards by allowing horizontal scroll.
      return { size: Math.max(28, Math.min(38, fit)), gap: gap };
    }
    var availDesktop = Math.min(1040, vw - 96);
    var fitD = Math.floor((availDesktop - gap * (cols - 1)) / cols);
    return { size: Math.max(26, Math.min(42, fitD)), gap: gap };
  }

  function applyBoardSizing() {
    if (!game) return;
    var s = computeCellSize(game.cols);
    boardEl.style.setProperty("--ms-cell", s.size + "px");
    boardEl.style.setProperty("--ms-gap", s.gap + "px");
    boardEl.style.gridTemplateColumns = "repeat(" + game.cols + ", var(--ms-cell))";
  }

  /* ---- Build & update tiles ---- */
  function buildGrid() {
    boardEl.innerHTML = "";
    tileEls = new Array(game.cols * game.rows);
    applyBoardSizing();

    var frag = document.createDocumentFragment();
    for (var i = 0; i < tileEls.length; i++) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ms-tile";
      btn.setAttribute("role", "gridcell");
      btn.dataset.idx = String(i);
      frag.appendChild(btn);
      tileEls[i] = btn;
    }
    boardEl.appendChild(frag);
  }

  function updateTile(idx) {
    var btn = tileEls[idx];
    if (!btn) return;
    var r = Math.floor(idx / game.cols) + 1;
    var c = (idx % game.cols) + 1;
    var finished = game.status === "win" || game.status === "lose";
    var cls = "ms-tile";
    var html = "";
    var label = "Row " + r + ", column " + c;

    if (game.revealed[idx]) {
      if (game.mineMap[idx]) {
        cls += idx === game.hitIndex ? " is-mine-hit" : " is-mine";
        html = MINE_SVG;
        label += ", mine";
      } else {
        cls += " is-revealed";
        var n = game.adj[idx];
        if (n > 0) {
          cls += " n-" + n;
          html = String(n);
          label += ", " + n + " adjacent mine" + (n === 1 ? "" : "s");
          if (!finished) cls += " is-chordable";
        } else {
          label += ", empty";
        }
      }
    } else if (game.flagged[idx]) {
      if (game.status === "lose" && !game.mineMap[idx]) {
        cls += " is-wrong-flag";
        html = WRONG_FLAG_SVG;
        label += ", wrong flag";
      } else {
        cls += " is-flagged";
        html = FLAG_SVG;
        label += ", flagged";
      }
    } else if (game.status === "lose" && game.mineMap[idx]) {
      cls += " is-mine";
      html = MINE_SVG;
      label += ", mine";
    } else {
      label += ", hidden";
    }

    if (finished) cls += " is-disabled";

    btn.className = cls;
    if (btn.innerHTML !== html) btn.innerHTML = html;
    btn.setAttribute("aria-label", label);
  }

  function updateAllTiles() {
    for (var i = 0; i < tileEls.length; i++) updateTile(i);
  }

  function updateHud(newBest) {
    if (minesLeftEl) minesLeftEl.textContent = String(game.mines - game.flagCount);
    if (timerEl) timerEl.textContent = formatTime(elapsedSecs);
    var b = bestTimes[bestKey()];
    if (bestEl) bestEl.textContent = typeof b === "number" ? formatTime(b) : "\u2014";

    sizeBtns.forEach(function (btn) {
      var active = btn.dataset.preset === prefs.preset;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    });

    if (customMetaEl) {
      customMetaEl.textContent = prefs.custom.cols + "\u00d7" + prefs.custom.rows + " \u00b7 " + prefs.custom.mines;
    }
    if (customForm) {
      customForm.hidden = prefs.preset !== "custom";
    }

    modeDigBtn.classList.toggle("is-active", mode === "dig");
    modeDigBtn.setAttribute("aria-pressed", mode === "dig" ? "true" : "false");
    modeFlagBtn.classList.toggle("is-active", mode === "flag");
    modeFlagBtn.setAttribute("aria-pressed", mode === "flag" ? "true" : "false");

    if (statusEl) {
      statusEl.className = "ms-status";
      if (game.status === "win") {
        statusEl.textContent = "Cleared!";
        statusEl.classList.add("is-win");
      } else if (game.status === "lose") {
        statusEl.textContent = "Mine triggered";
        statusEl.classList.add("is-lose");
      } else if (game.status === "ready") {
        statusEl.textContent = "First tap is always safe";
      } else {
        statusEl.textContent = mode === "flag" ? "Flag mode" : "Tap to reveal";
      }
    }

    if (endbarEl) {
      if (game.status === "win") {
        endbarEl.hidden = false;
        endbarEl.className = "ms-endbar is-win";
        if (endbarTitleEl) endbarTitleEl.textContent = "Field cleared!";
        if (endbarDetailEl) {
          endbarDetailEl.textContent = "Finished in " + formatTime(elapsedSecs) + (newBest ? " \u2022 New best!" : "");
        }
      } else if (game.status === "lose") {
        endbarEl.hidden = false;
        endbarEl.className = "ms-endbar is-lose";
        if (endbarTitleEl) endbarTitleEl.textContent = "Hit a mine";
        if (endbarDetailEl) {
          endbarDetailEl.textContent = game.revealedCount + " safe tiles cleared before the blast.";
        }
      } else {
        endbarEl.hidden = true;
      }
    }
  }

  /* ---- Actions ---- */
  function startNewGame() {
    stopTimer();
    elapsedSecs = 0;
    var cfg = activeConfig();
    game = createGame(cfg.cols, cfg.rows, cfg.mines);
    buildGrid();
    updateAllTiles();
    updateHud(false);
  }

  function finishCheck() {
    var newBest = false;
    if (game.status === "win") {
      elapsedSecs = Math.max(elapsedSecs, Math.floor((Date.now() - startTs) / 1000));
      stopTimer();
      var bk = bestKey();
      if (typeof bestTimes[bk] !== "number" || elapsedSecs < bestTimes[bk]) {
        bestTimes[bk] = elapsedSecs;
        newBest = true;
        saveBest();
      }
      updateAllTiles();
    } else if (game.status === "lose") {
      stopTimer();
      updateAllTiles();
    }
    updateHud(newBest);
  }

  function handleRevealOrChord(idx) {
    if (game.status === "win" || game.status === "lose") return;
    var wasReady = game.status === "ready";

    var changed;
    if (game.revealed[idx]) {
      changed = chordAt(game, idx);
    } else if (mode === "flag") {
      if (toggleFlagAt(game, idx)) {
        updateTile(idx);
        updateHud(false);
      }
      return;
    } else {
      changed = revealIndices(game, idx);
    }

    if (changed.length === 0) return;

    if (wasReady && game.status === "playing") {
      startTimer();
    }

    if (game.status === "win" || game.status === "lose") {
      finishCheck();
    } else {
      for (var i = 0; i < changed.length; i++) updateTile(changed[i]);
      updateHud(false);
    }
  }

  function handleFlagToggle(idx) {
    if (toggleFlagAt(game, idx)) {
      updateTile(idx);
      updateHud(false);
    }
  }

  function setMode(nextMode) {
    mode = nextMode === "flag" ? "flag" : "dig";
    updateHud(false);
  }

  function tileIndexFromEvent(e) {
    var target = e.target && e.target.closest ? e.target.closest(".ms-tile") : null;
    if (!target || !boardEl.contains(target)) return -1;
    var idx = parseInt(target.dataset.idx, 10);
    return Number.isInteger(idx) && idx >= 0 ? idx : -1;
  }

  function clearLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    touchOrigin = null;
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

  /* ---- Events ---- */
  boardEl.addEventListener("click", function (e) {
    if (longPressTriggered) {
      longPressTriggered = false;
      e.preventDefault();
      return;
    }
    var idx = tileIndexFromEvent(e);
    if (idx === -1) return;
    handleRevealOrChord(idx);
  });

  boardEl.addEventListener("contextmenu", function (e) {
    var idx = tileIndexFromEvent(e);
    if (idx === -1) return;
    e.preventDefault();
    handleFlagToggle(idx);
  });

  boardEl.addEventListener("touchstart", function (e) {
    if (e.touches.length !== 1) return;
    var idx = tileIndexFromEvent(e);
    if (idx === -1 || game.revealed[idx] || game.status === "win" || game.status === "lose") return;
    longPressTriggered = false;
    touchOrigin = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    longPressTimer = setTimeout(function () {
      longPressTimer = null;
      longPressTriggered = true;
      handleFlagToggle(idx);
      if (navigator.vibrate) {
        try { navigator.vibrate(14); } catch (err) {}
      }
    }, 380);
  }, { passive: true });

  boardEl.addEventListener("touchmove", function (e) {
    if (!touchOrigin || e.touches.length !== 1) {
      clearLongPress();
      return;
    }
    var dx = e.touches[0].clientX - touchOrigin.x;
    var dy = e.touches[0].clientY - touchOrigin.y;
    if (dx * dx + dy * dy > 100) clearLongPress();
  }, { passive: true });

  boardEl.addEventListener("touchend", clearLongPress, { passive: true });
  boardEl.addEventListener("touchcancel", clearLongPress, { passive: true });

  newGameBtn.addEventListener("click", startNewGame);
  if (playAgainBtn) playAgainBtn.addEventListener("click", startNewGame);
  modeDigBtn.addEventListener("click", function () { setMode("dig"); });
  modeFlagBtn.addEventListener("click", function () { setMode("flag"); });

  sizeBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var p = btn.dataset.preset;
      prefs.preset = p;
      savePrefs();
      if (p === "custom") {
        if (customW) customW.value = String(prefs.custom.cols);
        if (customH) customH.value = String(prefs.custom.rows);
        if (customM) customM.value = String(prefs.custom.mines);
      }
      startNewGame();
    });
  });

  if (customForm) {
    customForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var clamped = clampCustom(customW.value, customH.value, customM.value);
      prefs.custom = clamped;
      prefs.preset = "custom";
      customW.value = String(clamped.cols);
      customH.value = String(clamped.rows);
      customM.value = String(clamped.mines);
      savePrefs();
      startNewGame();
    });
  }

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
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.key === "f" || e.key === "F") {
      setMode(mode === "flag" ? "dig" : "flag");
    }
  });

  window.addEventListener("resize", applyBoardSizing);

  if (customW) customW.value = String(prefs.custom.cols);
  if (customH) customH.value = String(prefs.custom.rows);
  if (customM) customM.value = String(prefs.custom.mines);

  startNewGame();
})();
