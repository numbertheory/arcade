(function () {
  "use strict";

  var API_BASE = "/api/games/human-or-robot";
  var PROGRESS_KEY = "arcade-hor-progress";

  var statusEl = document.getElementById("hor-status");
  var diffBadgeEl = document.getElementById("hor-difficulty");
  var titleEl = document.getElementById("hor-puzzle-title");
  var progressEl = document.getElementById("hor-progress");
  var emptyEl = document.getElementById("hor-empty");
  var emptyTitleEl = document.getElementById("hor-empty-title");
  var emptyBodyEl = document.getElementById("hor-empty-body");
  var boardWrapEl = document.getElementById("hor-board-wrap");
  var gridEl = document.getElementById("hor-grid");
  var winBarEl = document.getElementById("hor-win-bar");
  var winDetailEl = document.getElementById("hor-win-detail");

  var newGameBtn = document.getElementById("hor-new-game");
  var playAgainBtn = document.getElementById("hor-play-again");
  var clearTagsBtn = document.getElementById("hor-clear-tags");
  var inspectBtn = document.getElementById("hor-inspect-btn");
  var hintBtn = document.getElementById("hor-hint-btn");

  var guessModalEl = document.getElementById("hor-guess-modal");
  var guessPosEl = document.getElementById("hor-guess-pos");
  var guessEmojiEl = document.getElementById("hor-guess-emoji");
  var guessNameEl = document.getElementById("hor-guess-name");
  var guessJobEl = document.getElementById("hor-guess-job");
  var guessFeedbackEl = document.getElementById("hor-guess-feedback");
  var guessCloseBtn = document.getElementById("hor-guess-close");
  var pickHumanBtn = document.getElementById("hor-pick-human");
  var pickRobotBtn = document.getElementById("hor-pick-robot");

  var inspectModalEl = document.getElementById("hor-inspect-modal");
  var inspectTitleEl = document.getElementById("hor-inspect-title");
  var inspectClueEl = document.getElementById("hor-inspect-clue");
  var inspectTermsEl = document.getElementById("hor-inspect-terms");
  var inspectCloseBtn = document.getElementById("hor-inspect-close");
  var inspectDoneBtn = document.getElementById("hor-inspect-done");

  var rulesBtn = document.getElementById("hor-rules-btn");
  var rulesModalEl = document.getElementById("hor-rules-modal");
  var rulesCloseBtn = document.getElementById("hor-rules-close");
  var rulesDoneBtn = document.getElementById("hor-rules-done");

  if (!gridEl || !newGameBtn) return;

  var glossary = {};
  var puzzle = null;        // current public puzzle object
  var cellByPos = {};       // pos -> cell
  var cardElsByPos = {};    // pos -> DOM card
  var tags = {};            // pos -> 0..4
  var dimmed = {};          // pos -> true
  var inspectMode = false;
  var activeGuessPos = null;
  var hintTargetPos = null;
  var hintSourcePositions = [];
  var lastClueTap = { pos: null, ts: 0 };
  var dimTimer = null;

  function setStatus(msg, tone) {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.className = "hor-status" + (tone ? " " + tone : "");
  }

  function revealedPositions() {
    if (!puzzle) return [];
    var out = [];
    for (var i = 0; i < puzzle.cells.length; i++) {
      if (puzzle.cells[i].revealed) out.push(puzzle.cells[i].pos);
    }
    return out;
  }

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /* Safe DOM highlighter for referenced names and jobs in clue text. */
  function appendHighlightedClue(container, clueText, refs) {
    container.innerHTML = "";
    var tokens = [];
    if (refs && Array.isArray(refs.names)) {
      refs.names.forEach(function (n) {
        if (n) tokens.push({ text: n, cls: "hor-ref-name", pattern: "\\b" + escapeRegExp(n) + "\\b" });
      });
    }
    if (refs && Array.isArray(refs.jobs)) {
      refs.jobs.forEach(function (j) {
        if (j) tokens.push({ text: j, cls: "hor-ref-job", pattern: "\\b" + escapeRegExp(j) + "s?\\b" });
      });
    }
    if (tokens.length === 0) {
      container.textContent = clueText;
      return;
    }

    tokens.sort(function (a, b) { return b.text.length - a.text.length; });
    var combined = new RegExp(
      "(" + tokens.map(function (t) { return t.pattern; }).join("|") + ")",
      "gi"
    );

    var parts = clueText.split(combined);
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      var matchedCls = "";
      for (var k = 0; k < tokens.length; k++) {
        var tkRe = new RegExp("^" + tokens[k].pattern + "$", "i");
        if (tkRe.test(part)) {
          matchedCls = tokens[k].cls;
          break;
        }
      }
      if (matchedCls) {
        var span = document.createElement("span");
        span.className = matchedCls;
        span.textContent = part;
        container.appendChild(span);
      } else {
        container.appendChild(document.createTextNode(part));
      }
    }
  }

  function findReferencedPositions(refs) {
    var out = {};
    if (!puzzle || !refs) return [];
    var nameSet = {};
    var jobSet = {};
    (refs.names || []).forEach(function (n) { nameSet[n.toLowerCase()] = true; });
    (refs.jobs || []).forEach(function (j) { jobSet[j.toLowerCase()] = true; });
    puzzle.cells.forEach(function (c) {
      if (nameSet[c.name.toLowerCase()] || jobSet[c.job.toLowerCase()]) {
        out[c.pos] = true;
      }
    });
    return Object.keys(out);
  }

  function bouncePositions(positions) {
    positions.forEach(function (pos) {
      var el = cardElsByPos[pos];
      if (!el) return;
      el.classList.remove("is-bouncing");
      void el.offsetWidth;
      el.classList.add("is-bouncing");
      setTimeout(function () {
        el.classList.remove("is-bouncing");
      }, 560);
    });
  }

  function highlightRefs(positions, on) {
    positions.forEach(function (pos) {
      var el = cardElsByPos[pos];
      if (el) el.classList.toggle("is-ref-highlight", on);
    });
  }

  function clearHint() {
    hintTargetPos = null;
    hintSourcePositions = [];
    Object.keys(cardElsByPos).forEach(function (pos) {
      cardElsByPos[pos].classList.remove("is-hint-target", "is-hint-source");
    });
  }

  function saveTagsState() {
    if (!puzzle) return;
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify({
        puzzleId: puzzle.id,
        tags: tags,
        dimmed: dimmed
      }));
    } catch (e) {}
  }

  function loadTagsState(puzzleId) {
    tags = {};
    dimmed = {};
    try {
      var raw = localStorage.getItem(PROGRESS_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (d && d.puzzleId === puzzleId) {
        if (d.tags && typeof d.tags === "object") tags = d.tags;
        if (d.dimmed && typeof d.dimmed === "object") dimmed = d.dimmed;
      }
    } catch (e) {}
  }

  /* ---- Render grid ---- */
  function renderCard(cell) {
    var el = document.createElement("div");
    el.className = "hor-card";
    el.setAttribute("role", "gridcell");
    el.tabIndex = 0;
    el.dataset.pos = cell.pos;

    if (cell.revealed) {
      el.classList.add(cell.role === "robot" ? "is-robot" : "is-human");
      if (dimmed[cell.pos]) el.classList.add("is-clue-dimmed");
      if (inspectMode) el.classList.add("is-inspectable");
    }
    if (tags[cell.pos]) {
      el.dataset.tag = String(tags[cell.pos]);
    }
    if (hintTargetPos === cell.pos) el.classList.add("is-hint-target");
    if (hintSourcePositions.indexOf(cell.pos) !== -1) el.classList.add("is-hint-source");

    var coord = document.createElement("span");
    coord.className = "hor-coord";
    coord.textContent = cell.pos;
    el.appendChild(coord);

    var tagBtn = document.createElement("button");
    tagBtn.type = "button";
    tagBtn.className = "hor-tag-btn";
    tagBtn.setAttribute("aria-label", "Cycle color tag on " + cell.name);
    tagBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      var next = ((tags[cell.pos] || 0) + 1) % 5;
      if (next === 0) {
        delete tags[cell.pos];
        delete el.dataset.tag;
      } else {
        tags[cell.pos] = next;
        el.dataset.tag = String(next);
      }
      saveTagsState();
    });
    el.appendChild(tagBtn);

    var head = document.createElement("div");
    head.className = "hor-card-head";

    var identity = document.createElement("div");
    identity.className = "hor-identity";

    var name = document.createElement("span");
    name.className = "hor-name";
    name.textContent = cell.name;
    identity.appendChild(name);

    var job = document.createElement("span");
    job.className = "hor-job";
    job.textContent = cell.job;
    identity.appendChild(job);

    var emoji = document.createElement("span");
    emoji.className = "hor-emoji";
    emoji.setAttribute("aria-hidden", "true");
    emoji.textContent = cell.emoji;

    head.appendChild(identity);
    head.appendChild(emoji);
    el.appendChild(head);

    if (cell.revealed) {
      var clue = document.createElement("div");
      clue.className = "hor-clue";
      appendHighlightedClue(clue, cell.clue || "", cell.refs);

      var refPositions = findReferencedPositions(cell.refs);
      clue.addEventListener("mouseenter", function () {
        highlightRefs(refPositions, true);
      });
      clue.addEventListener("mouseleave", function () {
        highlightRefs(refPositions, false);
      });
      clue.addEventListener("click", function (e) {
        e.stopPropagation();
        if (inspectMode) {
          openInspectModal(cell);
          return;
        }
        var now = Date.now();
        if (lastClueTap.pos === cell.pos && now - lastClueTap.ts < 320) {
          if (dimTimer) {
            clearTimeout(dimTimer);
            dimTimer = null;
          }
          lastClueTap = { pos: null, ts: 0 };
          if (refPositions.length > 0) {
            bouncePositions(refPositions);
          }
          return;
        }
        lastClueTap = { pos: cell.pos, ts: now };
        dimTimer = setTimeout(function () {
          dimTimer = null;
          if (dimmed[cell.pos]) delete dimmed[cell.pos];
          else dimmed[cell.pos] = true;
          el.classList.toggle("is-clue-dimmed", Boolean(dimmed[cell.pos]));
          saveTagsState();
        }, 210);
      });

      el.appendChild(clue);
    } else {
      var pill = document.createElement("span");
      pill.className = "hor-role-pill";
      pill.textContent = "Unknown";
      el.appendChild(pill);
    }

    el.addEventListener("click", function () {
      if (inspectMode) {
        if (cell.revealed) {
          openInspectModal(cell);
        } else {
          setStatus("Inspect mode: tap a revealed card to check its clue terms.", "is-inspect");
        }
        return;
      }
      if (!cell.revealed) {
        openGuessModal(cell);
      }
    });

    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        el.click();
      }
    });

    return el;
  }

  function render() {
    if (!puzzle) return;
    cellByPos = {};
    cardElsByPos = {};
    gridEl.innerHTML = "";

    var revCount = 0;
    puzzle.cells.forEach(function (c) {
      cellByPos[c.pos] = c;
      if (c.revealed) revCount++;
      var el = renderCard(c);
      cardElsByPos[c.pos] = el;
      gridEl.appendChild(el);
    });

    if (diffBadgeEl) {
      diffBadgeEl.hidden = false;
      diffBadgeEl.textContent = puzzle.difficulty;
      diffBadgeEl.className = "hor-diff-badge is-" + puzzle.difficulty;
    }
    if (titleEl) {
      titleEl.textContent = puzzle.title || "";
    }
    if (progressEl) {
      progressEl.textContent = revCount + " / 20";
    }
    if (inspectBtn) {
      inspectBtn.classList.toggle("is-active", inspectMode);
      inspectBtn.setAttribute("aria-pressed", inspectMode ? "true" : "false");
    }

    var complete = revCount >= puzzle.cells.length;
    if (winBarEl) {
      winBarEl.hidden = !complete;
      if (complete && winDetailEl) {
        winDetailEl.textContent = "You solved this " + puzzle.difficulty + " puzzle without guessing.";
      }
    }
  }

  /* ---- Guess dialog ---- */
  function openGuessModal(cell) {
    activeGuessPos = cell.pos;
    if (guessPosEl) guessPosEl.textContent = cell.pos;
    if (guessEmojiEl) guessEmojiEl.textContent = cell.emoji;
    if (guessNameEl) guessNameEl.textContent = cell.name;
    if (guessJobEl) guessJobEl.textContent = cell.job;
    if (guessFeedbackEl) {
      guessFeedbackEl.hidden = true;
      guessFeedbackEl.textContent = "";
    }
    if (guessModalEl) guessModalEl.hidden = false;
    if (pickHumanBtn) pickHumanBtn.focus();
  }

  function closeGuessModal() {
    activeGuessPos = null;
    if (guessModalEl) guessModalEl.hidden = true;
  }

  function submitGuess(role) {
    if (!puzzle || !activeGuessPos) return;
    var target = activeGuessPos;
    var body = {
      revealed: revealedPositions(),
      target: target,
      guess: role
    };
    pickHumanBtn.disabled = true;
    pickRobotBtn.disabled = true;

    fetch(API_BASE + "/puzzles/" + encodeURIComponent(puzzle.id) + "/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    })
      .then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); })
      .then(function (res) {
        pickHumanBtn.disabled = false;
        pickRobotBtn.disabled = false;

        if (res.status >= 400) {
          guessFeedbackEl.hidden = false;
          guessFeedbackEl.textContent = res.data.error || "Could not verify guess.";
          return;
        }
        var d = res.data;
        if (!d.ok) {
          guessFeedbackEl.hidden = false;
          guessFeedbackEl.textContent = d.message || "Try another deduction.";
          setStatus(d.message || "Keep deducing!", "is-warn");
          return;
        }

        // Update cell with revealed role & clue
        for (var i = 0; i < puzzle.cells.length; i++) {
          if (puzzle.cells[i].pos === target) {
            puzzle.cells[i] = d.cell;
            break;
          }
        }
        clearHint();
        closeGuessModal();
        setStatus(d.message, "");
        render();
      })
      .catch(function () {
        pickHumanBtn.disabled = false;
        pickRobotBtn.disabled = false;
        guessFeedbackEl.hidden = false;
        guessFeedbackEl.textContent = "Network error while checking guess.";
      });
  }

  /* ---- Inspect modal ---- */
  function openInspectModal(cell) {
    inspectMode = false;
    if (inspectBtn) {
      inspectBtn.classList.remove("is-active");
      inspectBtn.setAttribute("aria-pressed", "false");
    }
    if (inspectTitleEl) inspectTitleEl.textContent = cell.pos + " — " + cell.name + " (" + cell.job + ")";
    if (inspectClueEl) inspectClueEl.textContent = cell.clue || "";
    if (inspectTermsEl) {
      inspectTermsEl.innerHTML = "";
      var list = Array.isArray(cell.terms) && cell.terms.length > 0 ? cell.terms : ["truth"];
      list.forEach(function (key) {
        var text = glossary[key];
        if (!text) return;
        var item = document.createElement("div");
        item.className = "hor-term-item";
        item.textContent = text;
        inspectTermsEl.appendChild(item);
      });
      if (inspectTermsEl.children.length === 0) {
        var fallback = document.createElement("div");
        fallback.className = "hor-term-item";
        fallback.textContent = "Everyone speaks the truth, even robots. Professions never reveal role unless clues prove it.";
        inspectTermsEl.appendChild(fallback);
      }
    }
    if (inspectModalEl) inspectModalEl.hidden = false;
    setStatus("Tap an unrevealed card to deduce whether they are Human or Robot.", "");
    render();
  }

  function closeInspectModal() {
    if (inspectModalEl) inspectModalEl.hidden = true;
  }

  /* ---- Rules modal ---- */
  function openRulesModal() {
    if (rulesModalEl) rulesModalEl.hidden = false;
    if (rulesCloseBtn) rulesCloseBtn.focus();
  }

  function closeRulesModal() {
    if (rulesModalEl && !rulesModalEl.hidden) {
      rulesModalEl.hidden = true;
      if (rulesBtn) rulesBtn.focus();
    }
  }

  /* ---- Hint ---- */
  function requestHint() {
    if (!puzzle) return;
    hintBtn.disabled = true;
    fetch(API_BASE + "/puzzles/" + encodeURIComponent(puzzle.id) + "/hint", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revealed: revealedPositions() })
    })
      .then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); })
      .then(function (res) {
        hintBtn.disabled = false;
        if (res.status >= 400 || !res.data.ok) {
          setStatus((res.data && (res.data.message || res.data.error)) || "No hint available.", "is-warn");
          return;
        }
        clearHint();
        hintTargetPos = res.data.pos;
        hintSourcePositions = res.data.clue_sources || [];
        setStatus(res.data.message, "");
        render();
        bouncePositions([hintTargetPos]);
      })
      .catch(function () {
        hintBtn.disabled = false;
        setStatus("Network error while fetching hint.", "is-warn");
      });
  }

  /* ---- Load glossary & random puzzle ---- */
  function loadGlossary() {
    fetch(API_BASE + "/glossary")
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (data) { glossary = data || {}; })
      .catch(function () {});
  }

  function loadRandomPuzzle() {
    inspectMode = false;
    clearHint();
    closeGuessModal();
    closeInspectModal();
    if (winBarEl) winBarEl.hidden = true;
    setStatus("Loading puzzle\u2026", "");

    fetch(API_BASE + "/puzzles/random")
      .then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); })
      .then(function (res) {
        if (res.status >= 400) {
          puzzle = null;
          if (boardWrapEl) boardWrapEl.hidden = true;
          if (diffBadgeEl) diffBadgeEl.hidden = true;
          if (titleEl) titleEl.textContent = "";
          if (progressEl) progressEl.textContent = "0 / 20";
          if (emptyEl) emptyEl.hidden = false;
          if (emptyTitleEl) {
            emptyTitleEl.textContent = res.status === 503 ? "Database not connected" : "No puzzles stored yet";
          }
          if (emptyBodyEl) {
            emptyBodyEl.textContent = res.data.error || "Upload a puzzle via PUT /api/games/human-or-robot/puzzles.";
          }
          setStatus("Waiting for puzzles in database.", "is-warn");
          return;
        }

        puzzle = res.data;
        loadTagsState(puzzle.id);
        if (emptyEl) emptyEl.hidden = true;
        if (boardWrapEl) boardWrapEl.hidden = false;
        setStatus("Start from " + puzzle.starting_cell + " and deduce all 20 characters without guessing.", "");
        render();
      })
      .catch(function () {
        setStatus("Could not reach the server to load a puzzle.", "is-warn");
      });
  }

  /* ---- Wire events ---- */
  newGameBtn.addEventListener("click", loadRandomPuzzle);
  if (playAgainBtn) playAgainBtn.addEventListener("click", loadRandomPuzzle);
  if (clearTagsBtn) {
    clearTagsBtn.addEventListener("click", function () {
      tags = {};
      saveTagsState();
      render();
    });
  }
  if (inspectBtn) {
    inspectBtn.addEventListener("click", function () {
      inspectMode = !inspectMode;
      setStatus(
        inspectMode ? "Inspect mode: tap any revealed card to view its clue rules." : "Inspect mode off.",
        inspectMode ? "is-inspect" : ""
      );
      render();
    });
  }
  if (hintBtn) hintBtn.addEventListener("click", requestHint);

  if (pickHumanBtn) pickHumanBtn.addEventListener("click", function () { submitGuess("human"); });
  if (pickRobotBtn) pickRobotBtn.addEventListener("click", function () { submitGuess("robot"); });
  if (guessCloseBtn) guessCloseBtn.addEventListener("click", closeGuessModal);
  if (guessModalEl) {
    guessModalEl.addEventListener("click", function (e) {
      if (e.target === guessModalEl) closeGuessModal();
    });
  }

  if (inspectCloseBtn) inspectCloseBtn.addEventListener("click", closeInspectModal);
  if (inspectDoneBtn) inspectDoneBtn.addEventListener("click", closeInspectModal);
  if (inspectModalEl) {
    inspectModalEl.addEventListener("click", function (e) {
      if (e.target === inspectModalEl) closeInspectModal();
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
      closeGuessModal();
      closeInspectModal();
      closeRulesModal();
    }
  });

  loadGlossary();
  loadRandomPuzzle();
})();
