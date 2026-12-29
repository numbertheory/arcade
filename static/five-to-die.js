(function () {
  "use strict";

  var STATE_KEY = "arcade-five-to-die-state";
  var BEST_KEY = "arcade-five-to-die-best";

  var UPPER_CATEGORIES = [
    { key: "ones", name: "Ones", desc: "Sum of all 1s", face: 1 },
    { key: "twos", name: "Twos", desc: "Sum of all 2s", face: 2 },
    { key: "threes", name: "Threes", desc: "Sum of all 3s", face: 3 },
    { key: "fours", name: "Fours", desc: "Sum of all 4s", face: 4 },
    { key: "fives", name: "Fives", desc: "Sum of all 5s", face: 5 },
    { key: "sixes", name: "Sixes", desc: "Sum of all 6s", face: 6 }
  ];

  var LOWER_CATEGORIES = [
    { key: "threeOfKind", name: "Three of a Kind", desc: "3+ matching dice \u2022 sum" },
    { key: "fourOfKind", name: "Four of a Kind", desc: "4+ matching dice \u2022 sum" },
    { key: "fullHouse", name: "Full House", desc: "3 of one & 2 of another \u2022 25" },
    { key: "smallStraight", name: "Small Straight", desc: "4 in a row \u2022 30" },
    { key: "largeStraight", name: "Large Straight", desc: "5 in a row \u2022 40" },
    { key: "fiveToDie", name: "Five-to-Die", desc: "5 matching dice \u2022 50" },
    { key: "chance", name: "Chance", desc: "Sum of all 5 dice" }
  ];

  var ALL_CATEGORIES = UPPER_CATEGORIES.concat(LOWER_CATEGORIES);
  var UPPER_KEYS = UPPER_CATEGORIES.map(function (c) { return c.key; });
  var LOWER_KEYS = LOWER_CATEGORIES.map(function (c) { return c.key; });

  var PIP_MAP = {
    1: [[32, 32]],
    2: [[18, 18], [46, 46]],
    3: [[18, 18], [32, 32], [46, 46]],
    4: [[18, 18], [46, 18], [18, 46], [46, 46]],
    5: [[18, 18], [46, 18], [32, 32], [18, 46], [46, 46]],
    6: [[18, 17], [46, 17], [18, 32], [46, 32], [18, 47], [46, 47]]
  };

  var DEFAULT_SCATTER = [
    { nx: 0.14, ny: 0.18, rot: -10 },
    { nx: 0.72, ny: 0.16, rot: 12 },
    { nx: 0.44, ny: 0.48, rot: -6 },
    { nx: 0.2, ny: 0.76, rot: 9 },
    { nx: 0.78, ny: 0.74, rot: -13 }
  ];

  var diceEl = document.getElementById("ftd-dice");
  var holdSlotsEl = document.getElementById("ftd-hold-slots");
  var heldDividerEl = document.getElementById("ftd-held-divider");
  var rollBtn = document.getElementById("ftd-roll");
  var newGameBtn = document.getElementById("ftd-new-game");
  var playAgainBtn = document.getElementById("ftd-play-again");
  var roundEl = document.getElementById("ftd-round");
  var scoreTopEl = document.getElementById("ftd-score-top");
  var bestEl = document.getElementById("ftd-best");
  var rollsBadgeEl = document.getElementById("ftd-rolls-badge");
  var statusEl = document.getElementById("ftd-status");
  var upperRowsEl = document.getElementById("ftd-upper-rows");
  var lowerRowsEl = document.getElementById("ftd-lower-rows");
  var upperSubtotalEl = document.getElementById("ftd-upper-subtotal");
  var upperBonusEl = document.getElementById("ftd-upper-bonus");
  var upperProgressTextEl = document.getElementById("ftd-upper-progress-text");
  var upperProgressBarEl = document.getElementById("ftd-upper-progress-bar");
  var lowerSubtotalEl = document.getElementById("ftd-lower-subtotal");
  var fiveToDieBonusRowEl = document.getElementById("ftd-bonus-five-to-die-row");
  var fiveToDieBonusCountEl = document.getElementById("ftd-five-to-die-bonus-count");
  var fiveToDieBonusEl = document.getElementById("ftd-five-to-die-bonus");
  var grandTotalEl = document.getElementById("ftd-grand-total");
  var gameoverEl = document.getElementById("ftd-gameover");
  var newBestEl = document.getElementById("ftd-new-best");
  var finalScoreEl = document.getElementById("ftd-final-score");
  var gameoverDetailEl = document.getElementById("ftd-gameover-detail");

  if (!diceEl || !rollBtn || !upperRowsEl || !lowerRowsEl) {
    return;
  }

  var state = loadState() || freshState();
  var bestScore = loadBest();
  var newBestAchieved = false;
  var resetArmedTimer = null;
  var isRolling = false;
  var rollFinishTimer = null;
  var faceTimers = [];

  var dieButtons = [];
  var holdSlotEls = [];
  var rowButtons = {};
  var fieldLayout = null;

  var reducedMotionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function cloneScatter(list) {
    return list.map(function (s) {
      return { nx: s.nx, ny: s.ny, rot: s.rot };
    });
  }

  function emptyScores() {
    var scores = {};
    ALL_CATEGORIES.forEach(function (c) {
      scores[c.key] = null;
    });
    return scores;
  }

  function freshState() {
    return {
      dice: [1, 2, 3, 4, 5],
      held: [false, false, false, false, false],
      scatter: cloneScatter(DEFAULT_SCATTER),
      rollsLeft: 3,
      hasRolled: false,
      scores: emptyScores(),
      fiveToDieBonuses: 0,
      lastMessage: "Roll the dice to start round 1."
    };
  }

  function loadBest() {
    try {
      var raw = localStorage.getItem(BEST_KEY);
      if (raw === null) return null;
      var parsed = parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function saveBest(val) {
    try {
      localStorage.setItem(BEST_KEY, String(val));
    } catch (e) {}
  }

  function loadScatter(raw) {
    if (!Array.isArray(raw) || raw.length !== 5) {
      return cloneScatter(DEFAULT_SCATTER);
    }
    var valid = raw.every(function (s) {
      return s &&
        typeof s.nx === "number" && Number.isFinite(s.nx) && s.nx >= 0 && s.nx <= 1 &&
        typeof s.ny === "number" && Number.isFinite(s.ny) && s.ny >= 0 && s.ny <= 1 &&
        typeof s.rot === "number" && Number.isFinite(s.rot);
    });
    return valid ? cloneScatter(raw) : cloneScatter(DEFAULT_SCATTER);
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STATE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !Array.isArray(data.dice) || data.dice.length !== 5) return null;
      if (!Array.isArray(data.held) || data.held.length !== 5) return null;
      if (!data.scores || typeof data.scores !== "object") return null;

      var validDice = data.dice.every(function (v) {
        return Number.isInteger(v) && v >= 1 && v <= 6;
      });
      if (!validDice) return null;

      var cleanScores = emptyScores();
      ALL_CATEGORIES.forEach(function (c) {
        var v = data.scores[c.key];
        cleanScores[c.key] = Number.isInteger(v) && v >= 0 ? v : null;
      });

      var rollsLeft = Number.isInteger(data.rollsLeft) && data.rollsLeft >= 0 && data.rollsLeft <= 3
        ? data.rollsLeft
        : 3;

      return {
        dice: data.dice.slice(),
        held: data.held.map(Boolean),
        scatter: loadScatter(data.scatter),
        rollsLeft: rollsLeft,
        hasRolled: Boolean(data.hasRolled),
        scores: cleanScores,
        fiveToDieBonuses: Number.isInteger(data.fiveToDieBonuses) && data.fiveToDieBonuses >= 0
          ? data.fiveToDieBonuses
          : 0,
        lastMessage: typeof data.lastMessage === "string"
          ? data.lastMessage
          : "Roll the dice to continue."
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

  function counts(dice) {
    var map = [0, 0, 0, 0, 0, 0, 0];
    for (var i = 0; i < dice.length; i++) {
      map[dice[i]]++;
    }
    return map;
  }

  function sum(dice) {
    var total = 0;
    for (var i = 0; i < dice.length; i++) {
      total += dice[i];
    }
    return total;
  }

  function hasStraight(dice, length) {
    var seen = [false, false, false, false, false, false, false];
    for (var i = 0; i < dice.length; i++) {
      seen[dice[i]] = true;
    }
    var run = 0;
    for (var face = 1; face <= 6; face++) {
      if (seen[face]) {
        run++;
        if (run >= length) return true;
      } else {
        run = 0;
      }
    }
    return false;
  }

  function isFiveToDie(dice) {
    var first = dice[0];
    for (var i = 1; i < dice.length; i++) {
      if (dice[i] !== first) return false;
    }
    return true;
  }

  function isBonusFiveToDie() {
    return state.hasRolled && isFiveToDie(state.dice) && state.scores.fiveToDie === 50;
  }

  function calculateScore(key, dice, jokerActive) {
    var c = counts(dice);
    var total = sum(dice);
    var maxCount = 0;
    for (var face = 1; face <= 6; face++) {
      if (c[face] > maxCount) maxCount = c[face];
    }

    switch (key) {
      case "ones": return c[1] * 1;
      case "twos": return c[2] * 2;
      case "threes": return c[3] * 3;
      case "fours": return c[4] * 4;
      case "fives": return c[5] * 5;
      case "sixes": return c[6] * 6;
      case "threeOfKind": return maxCount >= 3 ? total : 0;
      case "fourOfKind": return maxCount >= 4 ? total : 0;
      case "fullHouse": {
        if (jokerActive) return 25;
        var has3 = false;
        var has2 = false;
        for (var f = 1; f <= 6; f++) {
          if (c[f] === 3) has3 = true;
          if (c[f] === 2) has2 = true;
        }
        return has3 && has2 ? 25 : 0;
      }
      case "smallStraight":
        return jokerActive || hasStraight(dice, 4) ? 30 : 0;
      case "largeStraight":
        return jokerActive || hasStraight(dice, 5) ? 40 : 0;
      case "fiveToDie":
        return maxCount === 5 ? 50 : 0;
      case "chance":
        return total;
      default:
        return 0;
    }
  }

  function getAllowedCategories() {
    var open = {};
    ALL_CATEGORIES.forEach(function (c) {
      open[c.key] = state.scores[c.key] === null;
    });

    if (!isBonusFiveToDie()) {
      return { allowed: open, jokerActive: false, forcedUpper: null };
    }

    var matchingUpper = UPPER_KEYS[state.dice[0] - 1];
    if (state.scores[matchingUpper] === null) {
      var onlyMatching = {};
      ALL_CATEGORIES.forEach(function (c) {
        onlyMatching[c.key] = c.key === matchingUpper;
      });
      return { allowed: onlyMatching, jokerActive: true, forcedUpper: matchingUpper };
    }

    var anyOpenLower = LOWER_KEYS.some(function (k) {
      return state.scores[k] === null;
    });

    var allowed = {};
    ALL_CATEGORIES.forEach(function (c) {
      var isLower = LOWER_KEYS.indexOf(c.key) !== -1;
      if (anyOpenLower) {
        allowed[c.key] = isLower && state.scores[c.key] === null;
      } else {
        allowed[c.key] = state.scores[c.key] === null;
      }
    });
    return { allowed: allowed, jokerActive: true, forcedUpper: null };
  }

  function roundsScored() {
    var n = 0;
    ALL_CATEGORIES.forEach(function (c) {
      if (state.scores[c.key] !== null) n++;
    });
    return n;
  }

  function computeTotals() {
    var upper = 0;
    UPPER_KEYS.forEach(function (k) {
      if (state.scores[k] !== null) upper += state.scores[k];
    });
    var upperBonus = upper >= 63 ? 35 : 0;

    var lower = 0;
    LOWER_KEYS.forEach(function (k) {
      if (state.scores[k] !== null) lower += state.scores[k];
    });
    var fiveToDieBonusPoints = state.fiveToDieBonuses * 100;
    var grandTotal = upper + upperBonus + lower + fiveToDieBonusPoints;

    return {
      upper: upper,
      upperBonus: upperBonus,
      lower: lower,
      fiveToDieBonusPoints: fiveToDieBonusPoints,
      grandTotal: grandTotal
    };
  }

  /* Field geometry: upper scatter area + dashed line + 5 bottom held slots. */
  function measureField() {
    var w = diceEl.clientWidth || 360;
    var h = diceEl.clientHeight || 300;
    var gap = Math.max(6, Math.min(12, Math.floor(w * 0.025)));
    var padX = Math.max(10, Math.min(18, Math.floor(w * 0.04)));
    var dieSize = Math.max(38, Math.min(68, Math.floor((w - padX * 2 - gap * 4) / 5)));

    var rowWidth = dieSize * 5 + gap * 4;
    var rowStartX = Math.round((w - rowWidth) / 2);
    var heldBottomPad = 12;
    var heldY = Math.max(0, h - heldBottomPad - dieSize);
    var lineY = Math.max(0, heldY - 18);

    var slots = [];
    for (var i = 0; i < 5; i++) {
      slots.push({
        x: rowStartX + i * (dieSize + gap),
        y: heldY,
        rot: 0
      });
    }

    var throwPadX = Math.max(12, Math.round(dieSize * 0.25));
    var throwPadTop = Math.max(12, Math.round(dieSize * 0.24));
    var throwPadBottom = 22; // keep rolled dice clearly above the "Held" line label
    var minX = throwPadX;
    var maxX = Math.max(minX, w - throwPadX - dieSize);
    var minY = throwPadTop;
    var maxY = Math.max(minY, lineY - throwPadBottom - dieSize);

    return {
      w: w,
      h: h,
      dieSize: dieSize,
      lineY: lineY,
      slots: slots,
      throwBox: { minX: minX, maxX: maxX, minY: minY, maxY: maxY }
    };
  }

  function applyFieldGeometry() {
    fieldLayout = measureField();
    if (heldDividerEl && heldDividerEl.style) {
      heldDividerEl.style.top = fieldLayout.lineY + "px";
    }
    for (var i = 0; i < 5; i++) {
      var slotEl = holdSlotEls[i];
      if (slotEl && slotEl.style) {
        slotEl.style.width = fieldLayout.dieSize + "px";
        slotEl.style.height = fieldLayout.dieSize + "px";
        slotEl.style.transform =
          "translate3d(" + fieldLayout.slots[i].x + "px, " + fieldLayout.slots[i].y + "px, 0)";
      }
      var btn = dieButtons[i];
      if (btn && btn.style) {
        btn.style.width = fieldLayout.dieSize + "px";
        btn.style.height = fieldLayout.dieSize + "px";
      }
    }
    positionDice();
  }

  function scatterToPixels(s, layout) {
    var box = layout.throwBox;
    var x = box.minX + s.nx * (box.maxX - box.minX);
    var y = box.minY + s.ny * (box.maxY - box.minY);
    return { x: Math.round(x), y: Math.round(y), rot: s.rot };
  }

  function getDieTarget(idx) {
    var layout = fieldLayout || measureField();
    if (!state.hasRolled || state.held[idx] || roundsScored() >= ALL_CATEGORIES.length) {
      return layout.slots[idx];
    }
    return scatterToPixels(state.scatter[idx], layout);
  }

  function formatTransform(pos, scale) {
    var tf = "translate3d(" + pos.x + "px, " + pos.y + "px, 0) rotate(" + pos.rot + "deg)";
    if (typeof scale === "number" && scale !== 1) {
      tf += " scale(" + scale + ")";
    }
    return tf;
  }

  function positionDice() {
    for (var i = 0; i < 5; i++) {
      var btn = dieButtons[i];
      if (btn && btn.style) {
        btn.style.transform = formatTransform(getDieTarget(i));
      }
    }
  }

  function randomFloat() {
    return Math.random();
  }

  /* Scatter unheld dice inside the throw area without overlapping each other. */
  function generateScatterForIndices(indices) {
    var layout = fieldLayout || measureField();
    var box = layout.throwBox;
    var rangeX = Math.max(1, box.maxX - box.minX);
    var rangeY = Math.max(1, box.maxY - box.minY);
    var minDist = layout.dieSize * 1.24;

    var placed = [];
    // Keep already-scattered unheld dice as obstacles if any are fixed.
    for (var k = 0; k < 5; k++) {
      if (indices.indexOf(k) === -1 && state.hasRolled && !state.held[k]) {
        placed.push(scatterToPixels(state.scatter[k], layout));
      }
    }

    var fallback = cloneScatter(DEFAULT_SCATTER);

    indices.forEach(function (idx, order) {
      var best = null;
      var bestMinDist = -1;
      var found = false;

      for (var attempt = 0; attempt < 90; attempt++) {
        // Leave slight bias away from exact dead-edge clustering.
        var nx = 0.04 + randomFloat() * 0.92;
        var ny = 0.04 + randomFloat() * 0.92;
        var px = box.minX + nx * rangeX;
        var py = box.minY + ny * rangeY;

        var closest = Infinity;
        for (var j = 0; j < placed.length; j++) {
          var dx = px - placed[j].x;
          var dy = py - placed[j].y;
          var d = Math.sqrt(dx * dx + dy * dy);
          if (d < closest) closest = d;
        }

        if (closest >= minDist) {
          best = {
            nx: nx,
            ny: ny,
            rot: Math.round((randomFloat() * 34) - 17),
            x: px,
            y: py
          };
          found = true;
          break;
        }

        if (closest > bestMinDist) {
          bestMinDist = closest;
          best = {
            nx: nx,
            ny: ny,
            rot: Math.round((randomFloat() * 34) - 17),
            x: px,
            y: py
          };
        }
      }

      if (!best) {
        var fb = fallback[(idx + order) % fallback.length];
        best = {
          nx: fb.nx,
          ny: fb.ny,
          rot: Math.round((randomFloat() * 28) - 14),
          x: box.minX + fb.nx * rangeX,
          y: box.minY + fb.ny * rangeY
        };
      }

      state.scatter[idx] = { nx: best.nx, ny: best.ny, rot: best.rot };
      placed.push({ x: best.x, y: best.y });
      void found;
    });
  }

  function dieSVG(value) {
    var pips = PIP_MAP[value] || PIP_MAP[1];
    var circles = pips.map(function (pt) {
      return '<circle cx="' + pt[0] + '" cy="' + pt[1] + '" r="5.6" fill="currentColor"></circle>';
    }).join("");
    return '<svg viewBox="0 0 64 64" aria-hidden="true">' + circles + "</svg>";
  }

  function setDieFace(btn, face) {
    var faceStr = String(face);
    if (btn.dataset.face !== faceStr) {
      btn.dataset.face = faceStr;
      btn.innerHTML = dieSVG(face);
    }
  }

  function buildBoard() {
    if (holdSlotsEl) {
      for (var s = 0; s < 5; s++) {
        var slot = document.createElement("div");
        slot.className = "ftd-hold-slot";
        holdSlotsEl.appendChild(slot);
        holdSlotEls.push(slot);
      }
    }

    for (var i = 0; i < 5; i++) {
      (function (idx) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ftd-die";
        setDieFace(btn, state.dice[idx]);
        btn.addEventListener("click", function () {
          toggleHold(idx);
        });
        diceEl.appendChild(btn);
        dieButtons.push(btn);
      })(i);
    }

    buildRows(UPPER_CATEGORIES, upperRowsEl);
    buildRows(LOWER_CATEGORIES, lowerRowsEl);
  }

  function buildRows(list, container) {
    list.forEach(function (cat) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ftd-row";
      btn.dataset.category = cat.key;
      btn.innerHTML =
        '<span class="ftd-row-info">' +
          '<span class="ftd-row-name">' + cat.name + "</span>" +
          '<span class="ftd-row-desc">' + cat.desc + "</span>" +
        "</span>" +
        '<span class="ftd-row-val">&mdash;</span>';
      btn.addEventListener("click", function () {
        scoreCategory(cat.key);
      });
      container.appendChild(btn);
      rowButtons[cat.key] = btn;
    });
  }

  function randomDie() {
    if (window.crypto && window.crypto.getRandomValues) {
      var buf = new Uint32Array(1);
      var max = 4294967292; // largest multiple of 6 below 2^32
      do {
        window.crypto.getRandomValues(buf);
      } while (buf[0] >= max);
      return (buf[0] % 6) + 1;
    }
    return Math.floor(Math.random() * 6) + 1;
  }

  function clearRollTimers() {
    if (rollFinishTimer) {
      clearTimeout(rollFinishTimer);
      rollFinishTimer = null;
    }
    for (var i = 0; i < faceTimers.length; i++) {
      clearTimeout(faceTimers[i]);
    }
    faceTimers = [];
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

  function rollDice() {
    if (isRolling || roundsScored() >= ALL_CATEGORIES.length || state.rollsLeft <= 0) {
      return;
    }
    disarmReset();
    clearRollTimers();

    var layout = fieldLayout || measureField();
    var wasRolled = state.hasRolled;
    var rollingIndices = [];
    var startPositions = {};

    for (var i = 0; i < 5; i++) {
      if (!wasRolled || !state.held[i]) {
        rollingIndices.push(i);
        // Launch from the held row behind the line on the first throw,
        // or lift straight from the die's previous spot on re-rolls.
        var fromPos = wasRolled ? scatterToPixels(state.scatter[i], layout) : layout.slots[i];
        startPositions[i] = { x: fromPos.x, y: fromPos.y, rot: fromPos.rot || 0 };
        state.dice[i] = randomDie();
      }
    }

    generateScatterForIndices(rollingIndices);
    state.hasRolled = true;
    state.rollsLeft--;

    if (isBonusFiveToDie()) {
      state.lastMessage = "Bonus Five-to-Die! +100 bonus when you score this turn.";
    } else if (isFiveToDie(state.dice) && state.scores.fiveToDie === null) {
      state.lastMessage = "FIVE-TO-DIE! Score it for 50 points.";
    } else if (state.rollsLeft === 0) {
      state.lastMessage = "No rolls left \u2014 pick a category to score.";
    } else {
      state.lastMessage = "Click dice to hold, roll again, or pick a category.";
    }

    saveState();

    var canAnimate = !prefersReducedMotion() &&
      dieButtons[0] &&
      typeof dieButtons[0].animate === "function";

    if (!canAnimate) {
      isRolling = false;
      render();
      return;
    }

    isRolling = true;
    render();
    animateThrow(rollingIndices, startPositions, layout);
  }

  function animateThrow(indices, startPositions, layout) {
    var maxEnd = 0;

    indices.forEach(function (idx, order) {
      var btn = dieButtons[idx];
      var start = startPositions[idx];
      var target = scatterToPixels(state.scatter[idx], layout);
      var delay = order * 34;
      var duration = 430 + (order % 3) * 45;
      var spinDir = randomFloat() < 0.5 ? -1 : 1;
      var spin = spinDir * (240 + Math.round(randomFloat() * 180));

      // Arc upward slightly beyond the midpoint so the throw feels tossed onto felt.
      var midX = Math.round(start.x + (target.x - start.x) * 0.56);
      var midY = Math.round(Math.min(start.y, target.y) - Math.max(18, layout.dieSize * 0.35));
      if (midY < 4) midY = 4;

      var settleX = Math.round(target.x + (target.x - midX) * 0.08);
      var settleY = Math.round(target.y + (target.y - midY) * 0.06);

      btn.classList.add("is-rolling");
      btn.style.transform = formatTransform(target);

      btn.animate(
        [
          {
            transform: formatTransform(start, 1),
            offset: 0
          },
          {
            transform: formatTransform({ x: midX, y: midY, rot: Math.round(spin * 0.55) }, 1.12),
            offset: 0.48
          },
          {
            transform: formatTransform({ x: settleX, y: settleY, rot: target.rot + spinDir * 10 }, 0.96),
            offset: 0.82
          },
          {
            transform: formatTransform(target, 1),
            offset: 1
          }
        ],
        {
          duration: duration,
          delay: delay,
          easing: "cubic-bezier(0.2, 0.75, 0.3, 1)",
          fill: "backwards"
        }
      );

      // Flash intermediate random pip faces mid-air before revealing the landed face.
      var finalFace = state.dice[idx];
      var flashes = 3;
      for (var step = 0; step < flashes; step++) {
        (function (b, fDelay) {
          var t = setTimeout(function () {
            setDieFace(b, 1 + Math.floor(Math.random() * 6));
          }, fDelay);
          faceTimers.push(t);
        })(btn, delay + Math.round(duration * (0.14 + step * 0.2)));
      }
      var landFaceTimer = setTimeout(function () {
        setDieFace(btn, finalFace);
      }, delay + Math.round(duration * 0.78));
      faceTimers.push(landFaceTimer);

      var endAt = delay + duration;
      if (endAt > maxEnd) maxEnd = endAt;
    });

    rollFinishTimer = setTimeout(function () {
      rollFinishTimer = null;
      isRolling = false;
      for (var i = 0; i < 5; i++) {
        dieButtons[i].classList.remove("is-rolling");
        setDieFace(dieButtons[i], state.dice[i]);
      }
      render();
    }, maxEnd + 20);
  }

  function toggleHold(idx) {
    if (isRolling || !state.hasRolled || roundsScored() >= ALL_CATEGORIES.length) {
      return;
    }
    disarmReset();
    state.held[idx] = !state.held[idx];
    saveState();
    render();
  }

  function scoreCategory(key) {
    if (isRolling || !state.hasRolled || state.scores[key] !== null) {
      return;
    }
    var rules = getAllowedCategories();
    if (!rules.allowed[key]) {
      return;
    }
    disarmReset();

    var bonusAdded = false;
    if (rules.jokerActive) {
      state.fiveToDieBonuses++;
      bonusAdded = true;
    }

    var pts = calculateScore(key, state.dice, rules.jokerActive);
    state.scores[key] = pts;

    var cat = ALL_CATEGORIES.filter(function (c) { return c.key === key; })[0];
    var scored = roundsScored();

    if (scored >= ALL_CATEGORIES.length) {
      var totals = computeTotals();
      if (bestScore === null || totals.grandTotal > bestScore) {
        bestScore = totals.grandTotal;
        newBestAchieved = true;
        saveBest(bestScore);
      } else {
        newBestAchieved = false;
      }
      state.held = [false, false, false, false, false];
      state.rollsLeft = 0;
      state.hasRolled = false;
      state.lastMessage = "Game complete! Final score: " + totals.grandTotal + ".";
    } else {
      state.held = [false, false, false, false, false];
      state.rollsLeft = 3;
      state.hasRolled = false;
      var msg = "Scored " + pts + " in " + cat.name;
      if (bonusAdded) {
        msg += " (+100 Five-to-Die bonus)";
      }
      state.lastMessage = msg + ". Roll for round " + (scored + 1) + ".";
    }

    saveState();
    render();
  }

  function resetGame() {
    clearRollTimers();
    isRolling = false;
    disarmReset();
    newBestAchieved = false;
    state = freshState();
    saveState();
    render();
  }

  function handleNewGameClick() {
    var inProgress = (roundsScored() > 0 || state.hasRolled) && roundsScored() < ALL_CATEGORIES.length;
    if (!inProgress) {
      resetGame();
      return;
    }
    if (newGameBtn.classList.contains("is-confirm")) {
      resetGame();
      return;
    }
    newGameBtn.classList.add("is-confirm");
    newGameBtn.textContent = "Tap to confirm";
    resetArmedTimer = setTimeout(disarmReset, 3500);
  }

  function render() {
    var scoredCount = roundsScored();
    var isOver = scoredCount >= ALL_CATEGORIES.length;
    var totals = computeTotals();
    var rules = getAllowedCategories();

    roundEl.textContent = isOver ? "Done" : (scoredCount + 1) + " / 13";
    scoreTopEl.textContent = String(totals.grandTotal);
    bestEl.textContent = bestScore === null ? "\u2014" : String(bestScore);

    if (isOver) {
      rollsBadgeEl.textContent = "Game over";
      rollsBadgeEl.classList.add("is-empty");
    } else {
      rollsBadgeEl.textContent = state.rollsLeft + (state.rollsLeft === 1 ? " roll left" : " rolls left");
      rollsBadgeEl.classList.toggle("is-empty", state.rollsLeft === 0);
    }

    statusEl.textContent = isRolling ? "Rolling\u2026" : state.lastMessage;
    statusEl.classList.toggle("is-joker", !isRolling && rules.jokerActive);

    rollBtn.disabled = isOver || isRolling || state.rollsLeft <= 0;
    if (isOver) {
      rollBtn.textContent = "Game complete";
    } else if (isRolling) {
      rollBtn.textContent = "Rolling\u2026";
    } else if (!state.hasRolled) {
      rollBtn.textContent = "Roll dice";
    } else if (state.rollsLeft === 0) {
      rollBtn.textContent = "Choose a category";
    } else {
      rollBtn.textContent = "Roll again (" + state.rollsLeft + " left)";
    }

    for (var i = 0; i < 5; i++) {
      var btn = dieButtons[i];
      if (!isRolling) {
        setDieFace(btn, state.dice[i]);
      }
      var held = state.hasRolled && state.held[i];
      btn.classList.toggle("is-held", held);
      btn.disabled = !state.hasRolled || isOver || isRolling;
      btn.setAttribute("aria-pressed", held ? "true" : "false");
      btn.setAttribute(
        "aria-label",
        "Die " + (i + 1) + ", value " + state.dice[i] +
          (state.hasRolled ? (held ? ", held behind line. Click to release" : ". Click to hold") : "")
      );
    }

    positionDice();

    // Hide score previews briefly while dice are tumbling so the roll isn't spoiled.
    var canScore = state.hasRolled && !isOver && !isRolling;

    var bestPreview = 0;
    if (canScore) {
      ALL_CATEGORIES.forEach(function (cat) {
        if (state.scores[cat.key] === null && rules.allowed[cat.key]) {
          var p = calculateScore(cat.key, state.dice, rules.jokerActive);
          if (p > bestPreview) bestPreview = p;
        }
      });
    }

    ALL_CATEGORIES.forEach(function (cat) {
      var btn = rowButtons[cat.key];
      var valEl = btn.querySelector(".ftd-row-val");
      var saved = state.scores[cat.key];

      btn.classList.remove("is-scored", "is-preview", "is-zero", "is-idle", "is-blocked", "is-best-preview", "is-joker-pick");

      if (saved !== null) {
        btn.disabled = true;
        btn.classList.add("is-scored");
        valEl.textContent = String(saved);
        btn.setAttribute("aria-label", cat.name + ", scored " + saved);
      } else if (canScore) {
        if (rules.allowed[cat.key]) {
          var preview = calculateScore(cat.key, state.dice, rules.jokerActive);
          btn.disabled = false;
          btn.classList.add("is-preview");
          if (preview === 0) {
            btn.classList.add("is-zero");
          } else if (rules.jokerActive && (cat.key === "fullHouse" || cat.key === "smallStraight" || cat.key === "largeStraight")) {
            btn.classList.add("is-joker-pick");
          } else if (preview === bestPreview && bestPreview > 0) {
            btn.classList.add("is-best-preview");
          }
          valEl.textContent = preview > 0 ? "+" + preview : "0";
          btn.setAttribute("aria-label", "Score " + preview + " in " + cat.name);
        } else {
          btn.disabled = true;
          btn.classList.add("is-blocked");
          valEl.textContent = "\u2014";
          btn.setAttribute("aria-label", cat.name + " unavailable due to Joker rule");
        }
      } else {
        btn.disabled = true;
        btn.classList.add("is-idle");
        valEl.textContent = "\u2014";
        btn.setAttribute("aria-label", cat.name + ", roll first to score");
      }
    });

    // Upper bonus progress
    var pct = Math.min(100, Math.round((totals.upper / 63) * 100));
    upperProgressBarEl.style.width = pct + "%";
    if (totals.upperBonus > 0) {
      upperProgressTextEl.textContent = totals.upper + " / 63 \u2022 Bonus earned!";
    } else {
      upperProgressTextEl.textContent = totals.upper + " / 63 for +35";
    }
    upperSubtotalEl.textContent = String(totals.upper);
    upperBonusEl.textContent = totals.upperBonus > 0 ? "+35" : "0";
    upperBonusEl.parentElement.classList.toggle("is-earned", totals.upperBonus > 0);

    fiveToDieBonusCountEl.textContent = "(" + state.fiveToDieBonuses + " \u00d7 100)";
    fiveToDieBonusEl.textContent = totals.fiveToDieBonusPoints > 0 ? "+" + totals.fiveToDieBonusPoints : "0";
    fiveToDieBonusRowEl.classList.toggle("is-earned", totals.fiveToDieBonusPoints > 0);

    lowerSubtotalEl.textContent = String(totals.lower + totals.fiveToDieBonusPoints);
    grandTotalEl.textContent = String(totals.grandTotal);

    gameoverEl.hidden = !isOver;
    if (isOver) {
      finalScoreEl.textContent = String(totals.grandTotal);
      newBestEl.hidden = !newBestAchieved;
      var parts = ["Upper: " + (totals.upper + totals.upperBonus)];
      if (totals.upperBonus > 0) parts[0] += " (incl. +35 bonus)";
      parts.push("Lower: " + (totals.lower + totals.fiveToDieBonusPoints));
      if (state.fiveToDieBonuses > 0) {
        parts.push(state.fiveToDieBonuses + " Five-to-Die bonus" + (state.fiveToDieBonuses === 1 ? "" : "es"));
      }
      gameoverDetailEl.textContent = parts.join(" \u2022 ");
    }
  }

  rollBtn.addEventListener("click", rollDice);
  if (newGameBtn) newGameBtn.addEventListener("click", handleNewGameClick);
  if (playAgainBtn) playAgainBtn.addEventListener("click", resetGame);

  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;

    if (e.key >= "1" && e.key <= "5") {
      if (!isRolling && state.hasRolled && roundsScored() < ALL_CATEGORIES.length) {
        e.preventDefault();
        toggleHold(parseInt(e.key, 10) - 1);
      }
      return;
    }

    if (e.key === "r" || e.key === "R") {
      if (!isRolling && roundsScored() < ALL_CATEGORIES.length && state.rollsLeft > 0) {
        e.preventDefault();
        rollDice();
      }
      return;
    }

    if (e.key === " " && tag !== "button" && tag !== "a") {
      if (!isRolling && roundsScored() < ALL_CATEGORIES.length && state.rollsLeft > 0) {
        e.preventDefault();
        rollDice();
      }
    }
  });

  if (typeof window.ResizeObserver === "function") {
    var ro = new window.ResizeObserver(function () {
      applyFieldGeometry();
    });
    ro.observe(diceEl);
  } else {
    window.addEventListener("resize", applyFieldGeometry);
  }

  buildBoard();
  applyFieldGeometry();
  render();
})();
