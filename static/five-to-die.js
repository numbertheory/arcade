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
  var CAT_BY_KEY = {};
  var CAT_INDEX = {};
  ALL_CATEGORIES.forEach(function (c, i) {
    CAT_BY_KEY[c.key] = c;
    CAT_INDEX[c.key] = i;
  });

  // Strong-play baseline remaining expected values and rough standard deviations per open box.
  var BASE_EV = {
    ones: 2.1,
    twos: 4.3,
    threes: 6.4,
    fours: 8.7,
    fives: 11.0,
    sixes: 13.5,
    threeOfKind: 21.8,
    fourOfKind: 13.2,
    fullHouse: 22.8,
    smallStraight: 26.8,
    largeStraight: 32.8,
    fiveToDie: 17.0,
    chance: 22.5
  };

  var BASE_STD = {
    ones: 1.0,
    twos: 2.0,
    threes: 3.0,
    fours: 4.0,
    fives: 5.0,
    sixes: 6.0,
    threeOfKind: 5.5,
    fourOfKind: 9.5,
    fullHouse: 6.5,
    smallStraight: 8.5,
    largeStraight: 13.5,
    fiveToDie: 22.0,
    chance: 4.2
  };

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

  // CPU pacing timings (ms) — deliberate so a human watching can follow every step.
  var CPU_DELAY = {
    beforeFirstRoll: 650,
    afterRoll: 850,
    holdEach: 270,
    beforeNextRoll: 580,
    beforeScore: 950,
    afterScore: 950
  };

  /* ---- DOM refs ---- */
  var trayEl = document.getElementById("ftd-tray");
  var diceEl = document.getElementById("ftd-dice");
  var holdSlotsEl = document.getElementById("ftd-hold-slots");
  var heldDividerEl = document.getElementById("ftd-held-divider");
  var rollBtn = document.getElementById("ftd-roll");
  var newGameBtn = document.getElementById("ftd-new-game");
  var playAgainBtn = document.getElementById("ftd-play-again");
  var roundEl = document.getElementById("ftd-round");
  var scoreHumanTopEl = document.getElementById("ftd-score-human-top");
  var scoreCpuTopEl = document.getElementById("ftd-score-cpu-top");
  var bestEl = document.getElementById("ftd-best");
  var turnBadgeEl = document.getElementById("ftd-turn-badge");
  var rollsBadgeEl = document.getElementById("ftd-rolls-badge");
  var trayHintEl = document.getElementById("ftd-tray-hint");
  var statusEl = document.getElementById("ftd-status");
  var colHumanEl = document.getElementById("ftd-col-human");
  var colCpuEl = document.getElementById("ftd-col-cpu");
  var upperRowsEl = document.getElementById("ftd-upper-rows");
  var lowerRowsEl = document.getElementById("ftd-lower-rows");

  var upperProgTextHumanEl = document.getElementById("ftd-upper-prog-text-human");
  var upperProgTextCpuEl = document.getElementById("ftd-upper-prog-text-cpu");
  var upperProgHumanEl = document.getElementById("ftd-upper-prog-human");
  var upperProgCpuEl = document.getElementById("ftd-upper-prog-cpu");
  var upperSubtotalHumanEl = document.getElementById("ftd-upper-subtotal-human");
  var upperSubtotalCpuEl = document.getElementById("ftd-upper-subtotal-cpu");
  var upperBonusHumanEl = document.getElementById("ftd-upper-bonus-human");
  var upperBonusCpuEl = document.getElementById("ftd-upper-bonus-cpu");
  var ftdBonusHumanEl = document.getElementById("ftd-ftd-bonus-human");
  var ftdBonusCpuEl = document.getElementById("ftd-ftd-bonus-cpu");
  var lowerSubtotalHumanEl = document.getElementById("ftd-lower-subtotal-human");
  var lowerSubtotalCpuEl = document.getElementById("ftd-lower-subtotal-cpu");
  var grandTotalHumanEl = document.getElementById("ftd-grand-total-human");
  var grandTotalCpuEl = document.getElementById("ftd-grand-total-cpu");

  var gameoverEl = document.getElementById("ftd-gameover");
  var gameoverTitleEl = document.getElementById("ftd-gameover-title");
  var newBestEl = document.getElementById("ftd-new-best");
  var finalHumanEl = document.getElementById("ftd-final-human");
  var finalCpuEl = document.getElementById("ftd-final-cpu");
  var gameoverDetailEl = document.getElementById("ftd-gameover-detail");

  if (!diceEl || !rollBtn || !upperRowsEl || !lowerRowsEl) {
    return;
  }

  /* ---- Core rules helpers ---- */
  function emptyScores() {
    var scores = {};
    ALL_CATEGORIES.forEach(function (c) { scores[c.key] = null; });
    return scores;
  }

  function freshPlayer() {
    return { scores: emptyScores(), fiveToDieBonuses: 0 };
  }

  function counts(dice) {
    var map = [0, 0, 0, 0, 0, 0, 0];
    for (var i = 0; i < dice.length; i++) map[dice[i]]++;
    return map;
  }

  function sumDice(dice) {
    var total = 0;
    for (var i = 0; i < dice.length; i++) total += dice[i];
    return total;
  }

  function hasStraightFromCounts(c, length) {
    var run = 0;
    for (var face = 1; face <= 6; face++) {
      if (c[face] > 0) {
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

  function calculateScoreFromCounts(key, c, total, jokerActive) {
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
        return jokerActive || hasStraightFromCounts(c, 4) ? 30 : 0;
      case "largeStraight":
        return jokerActive || hasStraightFromCounts(c, 5) ? 40 : 0;
      case "fiveToDie":
        return maxCount === 5 ? 50 : 0;
      case "chance":
        return total;
      default:
        return 0;
    }
  }

  function calculateScore(key, dice, jokerActive) {
    return calculateScoreFromCounts(key, counts(dice), sumDice(dice), jokerActive);
  }

  function getAllowedForPlayer(player, dice, rolled) {
    var open = {};
    ALL_CATEGORIES.forEach(function (c) {
      open[c.key] = player.scores[c.key] === null;
    });

    if (!rolled || !isFiveToDie(dice) || player.scores.fiveToDie !== 50) {
      return { allowed: open, jokerActive: false, forcedUpper: null };
    }

    var matchingUpper = UPPER_KEYS[dice[0] - 1];
    if (player.scores[matchingUpper] === null) {
      var onlyMatching = {};
      ALL_CATEGORIES.forEach(function (c) {
        onlyMatching[c.key] = c.key === matchingUpper;
      });
      return { allowed: onlyMatching, jokerActive: true, forcedUpper: matchingUpper };
    }

    var anyOpenLower = LOWER_KEYS.some(function (k) {
      return player.scores[k] === null;
    });

    var allowed = {};
    ALL_CATEGORIES.forEach(function (c) {
      var isLower = LOWER_KEYS.indexOf(c.key) !== -1;
      allowed[c.key] = anyOpenLower
        ? (isLower && player.scores[c.key] === null)
        : (player.scores[c.key] === null);
    });
    return { allowed: allowed, jokerActive: true, forcedUpper: null };
  }

  function roundsScored(player) {
    var n = 0;
    for (var i = 0; i < ALL_CATEGORIES.length; i++) {
      if (player.scores[ALL_CATEGORIES[i].key] !== null) n++;
    }
    return n;
  }

  function computeTotals(player) {
    var upper = 0;
    UPPER_KEYS.forEach(function (k) {
      if (player.scores[k] !== null) upper += player.scores[k];
    });
    var upperBonus = upper >= 63 ? 35 : 0;

    var lower = 0;
    LOWER_KEYS.forEach(function (k) {
      if (player.scores[k] !== null) lower += player.scores[k];
    });
    var fiveToDieBonusPoints = player.fiveToDieBonuses * 100;
    var grandTotal = upper + upperBonus + lower + fiveToDieBonusPoints;

    return {
      upper: upper,
      upperBonus: upperBonus,
      lower: lower,
      fiveToDieBonusPoints: fiveToDieBonusPoints,
      grandTotal: grandTotal
    };
  }

  /* ---- Exact 252-hand probability tables for CPU expectimax ---- */
  var AI_TABLES = buildAITables();

  function buildAITables() {
    var fact = [1, 1, 2, 6, 24, 120];
    var hands = []; // 252 canonical hands
    var handIndexByCode = new Int16Array(7776);
    handIndexByCode.fill(-1);

    function encode5(d) {
      return (((((d[0] - 1) * 6 + (d[1] - 1)) * 6 + (d[2] - 1)) * 6 + (d[3] - 1)) * 6 + (d[4] - 1));
    }

    function genHands(startFace, depth, arr) {
      if (depth === 5) {
        var c = counts(arr);
        var tot = sumDice(arr);
        var maxC = 0;
        for (var f = 1; f <= 6; f++) if (c[f] > maxC) maxC = c[f];
        var raw = new Float32Array(13);
        var jok = new Float32Array(13);
        for (var ci = 0; ci < 13; ci++) {
          var key = ALL_CATEGORIES[ci].key;
          raw[ci] = calculateScoreFromCounts(key, c, tot, false);
          jok[ci] = calculateScoreFromCounts(key, c, tot, true);
        }
        var idx = hands.length;
        handIndexByCode[encode5(arr)] = idx;
        hands.push({
          dice: arr.slice(),
          counts: c,
          sum: tot,
          isFTD: maxC === 5,
          raw: raw,
          jok: jok
        });
        return;
      }
      for (var face = startFace; face <= 6; face++) {
        arr[depth] = face;
        genHands(face, depth + 1, arr);
      }
    }
    genHands(1, 0, [1, 1, 1, 1, 1]);

    // Precompute all unordered outcome multisets of length r = 0..5 with exact probabilities.
    var outcomesByR = [];
    for (var r = 0; r <= 5; r++) {
      var list = [];
      (function genOut(remLen, startFace, outCounts) {
        if (remLen === 0) {
          var denom = 1;
          for (var f = 1; f <= 6; f++) denom *= fact[outCounts[f]];
          var ways = fact[r] / denom;
          list.push({ counts: outCounts.slice(), prob: ways / Math.pow(6, r) });
          return;
        }
        for (var face = startFace; face <= 6; face++) {
          outCounts[face]++;
          genOut(remLen - 1, face, outCounts);
          outCounts[face]--;
        }
      })(r, 1, [0, 0, 0, 0, 0, 0, 0]);
      outcomesByR.push(list);
    }

    // All 462 unique kept multisets of size 0..5 and exact transition lists to hand indices.
    var keeps = [];
    var keepKeyToIdx = Object.create(null);

    function keyFromCounts(c) {
      return "" + c[1] + c[2] + c[3] + c[4] + c[5] + c[6];
    }

    function countsToSorted5(c) {
      var out = [];
      for (var f = 1; f <= 6; f++) {
        for (var n = 0; n < c[f]; n++) out.push(f);
      }
      return out;
    }

    for (var k = 0; k <= 5; k++) {
      (function genKeep(remLen, startFace, kCounts) {
        if (remLen === 0) {
          var outs = outcomesByR[5 - k];
          var transH = new Int16Array(outs.length);
          var transP = new Float64Array(outs.length);
          var merged = [0, 0, 0, 0, 0, 0, 0];
          for (var oi = 0; oi < outs.length; oi++) {
            var oc = outs[oi].counts;
            for (var f = 1; f <= 6; f++) merged[f] = kCounts[f] + oc[f];
            transH[oi] = handIndexByCode[encode5(countsToSorted5(merged))];
            transP[oi] = outs[oi].prob;
          }
          var kIdx = keeps.length;
          keepKeyToIdx[keyFromCounts(kCounts)] = kIdx;
          keeps.push({
            size: k,
            counts: kCounts.slice(),
            transH: transH,
            transP: transP
          });
          return;
        }
        for (var face = startFace; face <= 6; face++) {
          kCounts[face]++;
          genKeep(remLen - 1, face, kCounts);
          kCounts[face]--;
        }
      })(k, 1, [0, 0, 0, 0, 0, 0, 0]);
    }

    // For each canonical hand, list all unique reachable keep indices (<= 32).
    var handSubsets = new Array(hands.length);
    for (var hi = 0; hi < hands.length; hi++) {
      var hc = hands[hi].counts;
      var subs = [];
      (function genSub(face, acc) {
        if (face > 6) {
          subs.push(keepKeyToIdx[keyFromCounts(acc)]);
          return;
        }
        for (var n = 0; n <= hc[face]; n++) {
          acc[face] = n;
          genSub(face + 1, acc);
        }
      })(1, [0, 0, 0, 0, 0, 0, 0]);
      handSubsets[hi] = subs;
    }

    return {
      hands: hands,
      keeps: keeps,
      handSubsets: handSubsets,
      handIndexByCode: handIndexByCode,
      encode5: encode5
    };
  }

  function normCdf(x) {
    // Fast accurate Abramowitz-Stegun approximation for standard normal CDF.
    var sign = x < 0 ? -1 : 1;
    var z = Math.abs(x) / Math.SQRT2;
    var t = 1 / (1 + 0.3275911 * z);
    var y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
    return 0.5 * (1 + sign * y);
  }

  function estimateRemainingUpper(scores) {
    var upper = 0;
    var maxPossible = 0;
    var expRem = 0;
    var varRem = 0;
    for (var i = 0; i < 6; i++) {
      var c = UPPER_CATEGORIES[i];
      if (scores[c.key] !== null) {
        upper += scores[c.key];
      } else {
        maxPossible += c.face * 5;
        // Realistic average when actively contesting the upper bonus (~2.7x–3.0x face).
        expRem += c.face * (c.face >= 4 ? 2.95 : 2.6);
        var sd = c.face * 1.2;
        varRem += sd * sd;
      }
    }
    var bonusEarned = upper >= 63 ? 35 : 0;
    var deficit = Math.max(0, 63 - upper);
    var bonusProb = 0;
    if (upper >= 63) {
      bonusProb = 1;
    } else if (deficit > maxPossible) {
      bonusProb = 0;
    } else if (varRem === 0) {
      bonusProb = 0;
    } else {
      bonusProb = normCdf((expRem - deficit) / Math.sqrt(varRem));
    }
    return {
      upper: upper,
      bonusEarned: bonusEarned,
      bonusProb: bonusProb,
      expectedBonus: bonusEarned > 0 ? 35 : 35 * bonusProb,
      varBonus: bonusEarned > 0 ? 0 : (35 * 35 * bonusProb * (1 - bonusProb))
    };
  }

  function estimatePlayerProjection(player) {
    var upperInfo = estimateRemainingUpper(player.scores);
    var knownLower = player.fiveToDieBonuses * 100;
    var remCount = 0;
    var remEV = 0;
    var remVar = upperInfo.varBonus;

    for (var i = 0; i < ALL_CATEGORIES.length; i++) {
      var key = ALL_CATEGORIES[i].key;
      var val = player.scores[key];
      if (val !== null) {
        if (LOWER_KEYS.indexOf(key) !== -1) knownLower += val;
      } else {
        remCount++;
      }
    }

    // Taper hard combo EVs slightly when very few turns remain.
    var turnFactor = Math.min(1, 0.55 + remCount * 0.045);
    for (var j = 0; j < ALL_CATEGORIES.length; j++) {
      var k = ALL_CATEGORIES[j].key;
      if (player.scores[k] !== null) continue;
      var ev = BASE_EV[k];
      if (k === "largeStraight" || k === "fiveToDie" || k === "fourOfKind") {
        ev *= turnFactor;
      } else if (k === "smallStraight" || k === "fullHouse") {
        ev *= Math.min(1, 0.75 + remCount * 0.025);
      }
      remEV += ev;
      var sd = BASE_STD[k];
      remVar += sd * sd;
    }

    // Ongoing bonus Five-to-Die upside if player already scored 50.
    if (player.scores.fiveToDie === 50 && remCount > 0) {
      var ftdBonusEV = remCount * 4.5;
      remEV += ftdBonusEV;
      remVar += remCount * 460;
    }

    return {
      total: upperInfo.upper + upperInfo.expectedBonus + knownLower + remEV,
      std: Math.max(1, Math.sqrt(remVar)),
      remCount: remCount,
      knownTotal: upperInfo.upper + upperInfo.bonusEarned + knownLower
    };
  }

  function buildAIContext(cpuPlayer, humanPlayer) {
    var humanProj = estimatePlayerProjection(humanPlayer);
    var cpuRemCount = ALL_CATEGORIES.length - roundsScored(cpuPlayer);
    var cpuBaseUpper = estimateRemainingUpper(cpuPlayer.scores);

    var cpuKnownLower = cpuPlayer.fiveToDieBonuses * 100;
    for (var i = 0; i < LOWER_KEYS.length; i++) {
      var lv = cpuPlayer.scores[LOWER_KEYS[i]];
      if (lv !== null) cpuKnownLower += lv;
    }

    // Exact terminal mode: Round 13, CPU's final category, human's final score is locked!
    var isFinalTurn = cpuRemCount === 1 && humanProj.remCount === 0;
    var humanFinal = humanProj.knownTotal;

    // Precompute per-category residual projection (excluding the category being scored right now)
    // so evaluating each hand takes pure arithmetic!
    var catMeta = new Array(13);
    var baseLowerRemEV = 0;
    var baseLowerRemVar = 0;
    for (var j = 0; j < LOWER_KEYS.length; j++) {
      var lk = LOWER_KEYS[j];
      if (cpuPlayer.scores[lk] !== null) continue;
      var tf = Math.min(1, 0.55 + Math.max(0, cpuRemCount - 1) * 0.045);
      var ev = BASE_EV[lk];
      if (lk === "largeStraight" || lk === "fiveToDie" || lk === "fourOfKind") ev *= tf;
      else if (lk === "smallStraight" || lk === "fullHouse") ev *= Math.min(1, 0.75 + Math.max(0, cpuRemCount - 1) * 0.025);
      baseLowerRemEV += ev;
      baseLowerRemVar += BASE_STD[lk] * BASE_STD[lk];
    }

    var baseUpperRemEV = 0;
    var baseUpperRemVar = 0;
    for (var u = 0; u < 6; u++) {
      var uk = UPPER_KEYS[u];
      if (cpuPlayer.scores[uk] !== null) continue;
      baseUpperRemEV += BASE_EV[uk];
      baseUpperRemVar += BASE_STD[uk] * BASE_STD[uk];
    }

    // Weight win-probability stronger in the second half so CPU adapts cleanly to human's board.
    var winWeight = 0;
    if (!isFinalTurn) {
      if (cpuRemCount <= 4) winWeight = 58;
      else if (cpuRemCount <= 7) winWeight = 36;
      else if (cpuRemCount <= 10) winWeight = 18;
      else winWeight = 8;
    }

    for (var ci = 0; ci < 13; ci++) {
      var key = ALL_CATEGORIES[ci].key;
      if (cpuPlayer.scores[key] !== null) {
        catMeta[ci] = null;
        continue;
      }
      var isUpper = ci < 6;
      var remAfter = cpuRemCount - 1;
      var evSelf = BASE_EV[key];
      if (key === "largeStraight" || key === "fiveToDie" || key === "fourOfKind") {
        evSelf *= Math.min(1, 0.55 + remAfter * 0.045);
      } else if (key === "smallStraight" || key === "fullHouse") {
        evSelf *= Math.min(1, 0.75 + remAfter * 0.025);
      }
      var remUpperEV = isUpper ? (baseUpperRemEV - evSelf) : baseUpperRemEV;
      var remLowerEV = isUpper ? baseLowerRemEV : (baseLowerRemEV - evSelf);
      var remVar = (isUpper ? (baseUpperRemVar - BASE_STD[key] * BASE_STD[key]) : baseUpperRemVar) +
        (isUpper ? baseLowerRemVar : (baseLowerRemVar - BASE_STD[key] * BASE_STD[key]));
      if (remVar < 0) remVar = 0;

      // Upper bonus remaining stats after closing `key`.
      var maxRemUp = 0;
      var expRemUp = 0;
      var varRemUp = 0;
      for (var uf = 0; uf < 6; uf++) {
        var uCat = UPPER_CATEGORIES[uf];
        if (cpuPlayer.scores[uCat.key] !== null || uCat.key === key) continue;
        maxRemUp += uCat.face * 5;
        expRemUp += uCat.face * (uCat.face >= 4 ? 2.95 : 2.6);
        var sdU = uCat.face * 1.2;
        varRemUp += sdU * sdU;
      }

      // Slight early protection for Chance so CPU doesn't dump a low roll into it too early.
      var flexBonus = 0;
      if (key === "chance" && remAfter >= 5) flexBonus = -2.2;

      catMeta[ci] = {
        key: key,
        isUpper: isUpper,
        remAfter: remAfter,
        remUpperEV: remUpperEV,
        remLowerEV: remLowerEV,
        remVar: remVar,
        maxRemUp: maxRemUp,
        expRemUp: expRemUp,
        stdRemUp: Math.sqrt(varRemUp),
        flexBonus: flexBonus
      };
    }

    return {
      cpuScores: cpuPlayer.scores,
      cpuBaseUpper: cpuBaseUpper.upper,
      cpuKnownLower: cpuKnownLower,
      cpuHasFTDBonusActive: cpuPlayer.scores.fiveToDie === 50,
      cpuRemCount: cpuRemCount,
      humanProj: humanProj,
      humanFinal: humanFinal,
      isFinalTurn: isFinalTurn,
      winWeight: winWeight,
      catMeta: catMeta
    };
  }

  function evaluateCategoryForHand(hand, ci, ctx, bonusFTD) {
    var meta = ctx.catMeta[ci];
    if (!meta) return -1e9;
    var pts = bonusFTD ? hand.jok[ci] : hand.raw[ci];
    var ftdBonusPts = bonusFTD ? 100 : 0;

    var newUpper = ctx.cpuBaseUpper + (meta.isUpper ? pts : 0);
    var newLower = ctx.cpuKnownLower + (meta.isUpper ? 0 : pts) + ftdBonusPts;
    var newUpperBonus = newUpper >= 63 ? 35 : 0;

    if (ctx.isFinalTurn) {
      var finalScore = newUpper + newUpperBonus + newLower;
      if (finalScore > ctx.humanFinal) return 100000 + finalScore;
      if (finalScore === ctx.humanFinal) return 50000 + finalScore;
      return finalScore;
    }

    var expBonus = 0;
    var varBonus = 0;
    if (newUpper >= 63) {
      expBonus = 35;
    } else {
      var deficit = 63 - newUpper;
      if (deficit <= meta.maxRemUp && meta.stdRemUp > 0) {
        var bp = normCdf((meta.expRemUp - deficit) / meta.stdRemUp);
        expBonus = 35 * bp;
        varBonus = 35 * 35 * bp * (1 - bp);
      }
    }

    // Ongoing bonus Five-to-Die upside if we already hold 50 or just scored 50.
    var ftdOptionEV = 0;
    var ftdOptionVar = 0;
    var hasActive50 = ctx.cpuHasFTDBonusActive || (meta.key === "fiveToDie" && pts === 50);
    if (hasActive50 && meta.remAfter > 0) {
      ftdOptionEV = meta.remAfter * 4.5;
      ftdOptionVar = meta.remAfter * 460;
    }

    var projCPU = newUpper + expBonus + newLower + meta.remUpperEV + meta.remLowerEV + ftdOptionEV;
    var cpuStd = Math.sqrt(meta.remVar + varBonus + ftdOptionVar);
    var combinedStd = Math.max(8, Math.sqrt(cpuStd * cpuStd + ctx.humanProj.std * ctx.humanProj.std));
    var winProb = normCdf((projCPU - ctx.humanProj.total) / combinedStd);

    // Subtle incentive to avoid throwing away Five-to-Die as 0 early while bonus chance lives.
    var zeroFTDPenalty = (meta.key === "fiveToDie" && pts === 0 && meta.remAfter >= 2) ? -1.5 : 0;

    return projCPU + ctx.winWeight * winProb + meta.flexBonus + zeroFTDPenalty;
  }

  function bestCategoryForHand(hand, ctx) {
    var bonusFTD = hand.isFTD && ctx.cpuHasFTDBonusActive;
    var bestVal = -1e12;
    var bestCi = -1;

    if (bonusFTD) {
      var matchingCi = hand.dice[0] - 1;
      if (ctx.catMeta[matchingCi]) {
        return {
          ci: matchingCi,
          key: ALL_CATEGORIES[matchingCi].key,
          value: evaluateCategoryForHand(hand, matchingCi, ctx, true),
          bonusFTD: true
        };
      }
      var anyLower = false;
      for (var lc = 6; lc < 13; lc++) {
        if (ctx.catMeta[lc]) {
          anyLower = true;
          var lv = evaluateCategoryForHand(hand, lc, ctx, true);
          if (lv > bestVal) {
            bestVal = lv;
            bestCi = lc;
          }
        }
      }
      if (anyLower) {
        return { ci: bestCi, key: ALL_CATEGORIES[bestCi].key, value: bestVal, bonusFTD: true };
      }
    }

    for (var ci = 0; ci < 13; ci++) {
      if (!ctx.catMeta[ci]) continue;
      var v = evaluateCategoryForHand(hand, ci, ctx, bonusFTD);
      if (v > bestVal) {
        bestVal = v;
        bestCi = ci;
      }
    }
    return {
      ci: bestCi,
      key: ALL_CATEGORIES[bestCi].key,
      value: bestVal,
      bonusFTD: bonusFTD
    };
  }

  /* Returns { action: "score", key, bonusFTD, value } or { action: "hold", mask: [bool*5], value } */
  function cpuChooseMove(dice, rollsLeft, cpuPlayer, humanPlayer) {
    var ctx = buildAIContext(cpuPlayer, humanPlayer);
    var sorted = dice.slice().sort(function (a, b) { return a - b; });
    var hIdx = AI_TABLES.handIndexByCode[AI_TABLES.encode5(sorted)];
    var hands = AI_TABLES.hands;
    var keeps = AI_TABLES.keeps;

    // Terminal value V0[h] for scoring immediately on every canonical hand.
    var V0 = new Float64Array(hands.length);
    for (var i = 0; i < hands.length; i++) {
      V0[i] = bestCategoryForHand(hands[i], ctx).value;
    }

    var scoreNow = bestCategoryForHand(hands[hIdx], ctx);
    if (rollsLeft <= 0) {
      return { action: "score", key: scoreNow.key, bonusFTD: scoreNow.bonusFTD, value: scoreNow.value };
    }

    // Exact 1-roll expected value E1 for all 462 kept multisets.
    var E1 = new Float64Array(keeps.length);
    for (var k = 0; k < keeps.length; k++) {
      var kp = keeps[k];
      var sum = 0;
      var tH = kp.transH;
      var tP = kp.transP;
      for (var t = 0; t < tH.length; t++) {
        sum += tP[t] * V0[tH[t]];
      }
      E1[k] = sum;
    }

    var targetTable = E1;
    if (rollsLeft >= 2) {
      // Exact 1-roll-left optimal value V1[h] for all 252 canonical hands.
      var V1 = new Float64Array(hands.length);
      for (var hi = 0; hi < hands.length; hi++) {
        var subs1 = AI_TABLES.handSubsets[hi];
        var best1 = -1e12;
        for (var si = 0; si < subs1.length; si++) {
          var ev1 = E1[subs1[si]];
          if (ev1 > best1) best1 = ev1;
        }
        V1[hi] = best1;
      }

      // Compute exact E2 only for the <= 32 unique subsets of our current hand.
      var curSubs = AI_TABLES.handSubsets[hIdx];
      var bestKeep = -1;
      var bestVal = -1e12;
      for (var s = 0; s < curSubs.length; s++) {
        var ki = curSubs[s];
        var keepObj = keeps[ki];
        var ev2 = 0;
        for (var t2 = 0; t2 < keepObj.transH.length; t2++) {
          ev2 += keepObj.transP[t2] * V1[keepObj.transH[t2]];
        }
        // Tiny tie-breaker preferring keeping all 5 if EV is identical.
        if (keepObj.size === 5) ev2 += 1e-6;
        if (ev2 > bestVal) {
          bestVal = ev2;
          bestKeep = ki;
        }
      }
      if (keeps[bestKeep].size === 5 || scoreNow.value >= bestVal - 1e-5) {
        return { action: "score", key: scoreNow.key, bonusFTD: scoreNow.bonusFTD, value: scoreNow.value };
      }
      return { action: "hold", mask: keepCountsToMask(dice, keeps[bestKeep].counts), value: bestVal };
    }

    // rollsLeft === 1
    var subs = AI_TABLES.handSubsets[hIdx];
    var bestK1 = -1;
    var bestV1 = -1e12;
    for (var s1 = 0; s1 < subs.length; s1++) {
      var kIdx = subs[s1];
      var val1 = targetTable[kIdx];
      if (keeps[kIdx].size === 5) val1 += 1e-6;
      if (val1 > bestV1) {
        bestV1 = val1;
        bestK1 = kIdx;
      }
    }
    if (keeps[bestK1].size === 5 || scoreNow.value >= bestV1 - 1e-5) {
      return { action: "score", key: scoreNow.key, bonusFTD: scoreNow.bonusFTD, value: scoreNow.value };
    }
    return { action: "hold", mask: keepCountsToMask(dice, keeps[bestK1].counts), value: bestV1 };
  }

  function keepCountsToMask(dice, targetCounts) {
    var rem = targetCounts.slice();
    var mask = [false, false, false, false, false];
    for (var i = 0; i < 5; i++) {
      var f = dice[i];
      if (rem[f] > 0) {
        mask[i] = true;
        rem[f]--;
      }
    }
    return mask;
  }

  /* ---- State & persistence ---- */
  function cloneScatter(list) {
    return list.map(function (s) {
      return { nx: s.nx, ny: s.ny, rot: s.rot };
    });
  }

  function freshState() {
    return {
      v: 2,
      turn: "human",
      human: freshPlayer(),
      cpu: freshPlayer(),
      dice: [1, 2, 3, 4, 5],
      held: [false, false, false, false, false],
      scatter: cloneScatter(DEFAULT_SCATTER),
      rollsLeft: 3,
      hasRolled: false,
      lastMessage: "Your turn \u2014 roll the dice to start round 1."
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
    if (!Array.isArray(raw) || raw.length !== 5) return cloneScatter(DEFAULT_SCATTER);
    var valid = raw.every(function (s) {
      return s &&
        typeof s.nx === "number" && Number.isFinite(s.nx) && s.nx >= 0 && s.nx <= 1 &&
        typeof s.ny === "number" && Number.isFinite(s.ny) && s.ny >= 0 && s.ny <= 1 &&
        typeof s.rot === "number" && Number.isFinite(s.rot);
    });
    return valid ? cloneScatter(raw) : cloneScatter(DEFAULT_SCATTER);
  }

  function cleanPlayer(raw) {
    if (!raw || !raw.scores || typeof raw.scores !== "object") return null;
    var scores = emptyScores();
    ALL_CATEGORIES.forEach(function (c) {
      var v = raw.scores[c.key];
      scores[c.key] = Number.isInteger(v) && v >= 0 ? v : null;
    });
    var bonuses = Number.isInteger(raw.fiveToDieBonuses) && raw.fiveToDieBonuses >= 0
      ? raw.fiveToDieBonuses
      : 0;
    return { scores: scores, fiveToDieBonuses: bonuses };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STATE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || data.v !== 2) return null;
      if (!Array.isArray(data.dice) || data.dice.length !== 5) return null;
      if (!Array.isArray(data.held) || data.held.length !== 5) return null;
      var human = cleanPlayer(data.human);
      var cpu = cleanPlayer(data.cpu);
      if (!human || !cpu) return null;
      var validDice = data.dice.every(function (v) {
        return Number.isInteger(v) && v >= 1 && v <= 6;
      });
      if (!validDice) return null;
      var rollsLeft = Number.isInteger(data.rollsLeft) && data.rollsLeft >= 0 && data.rollsLeft <= 3
        ? data.rollsLeft
        : 3;
      return {
        v: 2,
        turn: data.turn === "cpu" ? "cpu" : "human",
        human: human,
        cpu: cpu,
        dice: data.dice.slice(),
        held: data.held.map(Boolean),
        scatter: loadScatter(data.scatter),
        rollsLeft: rollsLeft,
        hasRolled: Boolean(data.hasRolled),
        lastMessage: typeof data.lastMessage === "string" ? data.lastMessage : "Roll the dice to continue."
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
  var bestScore = loadBest();
  var newBestAchieved = false;
  var resetArmedTimer = null;
  var isRolling = false;
  var rollFinishTimer = null;
  var faceTimers = [];
  var cpuTimers = [];
  var turnToken = 0;
  var lastScoredCell = null; // { player: "human"|"cpu", key }

  var dieButtons = [];
  var holdSlotEls = [];
  var humanCells = {};
  var cpuCells = {};
  var fieldLayout = null;

  var reducedMotionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function isGameOver() {
    return roundsScored(state.human) >= ALL_CATEGORIES.length &&
      roundsScored(state.cpu) >= ALL_CATEGORIES.length;
  }

  function scheduleCpu(fn, ms) {
    var token = turnToken;
    var t = setTimeout(function () {
      if (token !== turnToken) return;
      fn();
    }, ms);
    cpuTimers.push(t);
    return t;
  }

  function clearCpuTimers() {
    turnToken++;
    for (var i = 0; i < cpuTimers.length; i++) {
      clearTimeout(cpuTimers[i]);
    }
    cpuTimers = [];
  }

  /* ---- Field geometry & animation ---- */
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
      slots.push({ x: rowStartX + i * (dieSize + gap), y: heldY, rot: 0 });
    }

    var throwPadX = Math.max(12, Math.round(dieSize * 0.25));
    var throwPadTop = Math.max(12, Math.round(dieSize * 0.24));
    var throwPadBottom = 22;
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
    if (!state.hasRolled || state.held[idx] || isGameOver()) {
      return layout.slots[idx];
    }
    return scatterToPixels(state.scatter[idx], layout);
  }

  function formatTransform(pos, scale) {
    var tf = "translate3d(" + pos.x + "px, " + pos.y + "px, 0) rotate(" + pos.rot + "deg)";
    if (typeof scale === "number" && scale !== 1) tf += " scale(" + scale + ")";
    return tf;
  }

  function positionDice() {
    for (var i = 0; i < 5; i++) {
      var btn = dieButtons[i];
      if (btn && btn.style) btn.style.transform = formatTransform(getDieTarget(i));
    }
  }

  function generateScatterForIndices(indices) {
    var layout = fieldLayout || measureField();
    var box = layout.throwBox;
    var rangeX = Math.max(1, box.maxX - box.minX);
    var rangeY = Math.max(1, box.maxY - box.minY);
    var minDist = layout.dieSize * 1.24;

    var placed = [];
    for (var k = 0; k < 5; k++) {
      if (indices.indexOf(k) === -1 && state.hasRolled && !state.held[k]) {
        placed.push(scatterToPixels(state.scatter[k], layout));
      }
    }

    var fallback = cloneScatter(DEFAULT_SCATTER);

    indices.forEach(function (idx, order) {
      var best = null;
      var bestMinDist = -1;

      for (var attempt = 0; attempt < 90; attempt++) {
        var nx = 0.04 + Math.random() * 0.92;
        var ny = 0.04 + Math.random() * 0.92;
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
          best = { nx: nx, ny: ny, rot: Math.round(Math.random() * 34 - 17), x: px, y: py };
          break;
        }
        if (closest > bestMinDist) {
          bestMinDist = closest;
          best = { nx: nx, ny: ny, rot: Math.round(Math.random() * 34 - 17), x: px, y: py };
        }
      }

      if (!best) {
        var fb = fallback[(idx + order) % fallback.length];
        best = {
          nx: fb.nx,
          ny: fb.ny,
          rot: Math.round(Math.random() * 28 - 14),
          x: box.minX + fb.nx * rangeX,
          y: box.minY + fb.ny * rangeY
        };
      }

      state.scatter[idx] = { nx: best.nx, ny: best.ny, rot: best.rot };
      placed.push({ x: best.x, y: best.y });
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
      var row = document.createElement("div");
      row.className = "ftd-row";
      row.dataset.category = cat.key;

      var info = document.createElement("div");
      info.className = "ftd-row-info";
      info.innerHTML =
        '<span class="ftd-row-name">' + cat.name + "</span>" +
        '<span class="ftd-row-desc">' + cat.desc + "</span>";

      var hCell = document.createElement("button");
      hCell.type = "button";
      hCell.className = "ftd-cell ftd-cell-human";
      hCell.dataset.category = cat.key;
      hCell.innerHTML = '<span class="ftd-cell-val">&mdash;</span>';
      hCell.addEventListener("click", function () {
        scoreHumanCategory(cat.key);
      });

      var cCell = document.createElement("div");
      cCell.className = "ftd-cell ftd-cell-cpu";
      cCell.dataset.category = cat.key;
      cCell.innerHTML = '<span class="ftd-cell-val">&mdash;</span>';

      row.appendChild(info);
      row.appendChild(hCell);
      row.appendChild(cCell);
      container.appendChild(row);

      humanCells[cat.key] = hCell;
      cpuCells[cat.key] = cCell;
    });
  }

  function randomDie() {
    if (window.crypto && window.crypto.getRandomValues) {
      var buf = new Uint32Array(1);
      var max = 4294967292;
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

  function performRoll(onDone) {
    clearRollTimers();
    var layout = fieldLayout || measureField();
    var wasRolled = state.hasRolled;
    var rollingIndices = [];
    var startPositions = {};

    for (var i = 0; i < 5; i++) {
      if (!wasRolled || !state.held[i]) {
        rollingIndices.push(i);
        var fromPos = wasRolled ? scatterToPixels(state.scatter[i], layout) : layout.slots[i];
        startPositions[i] = { x: fromPos.x, y: fromPos.y, rot: fromPos.rot || 0 };
        state.dice[i] = randomDie();
      }
    }

    generateScatterForIndices(rollingIndices);
    state.hasRolled = true;
    state.rollsLeft--;

    var activePlayer = state.turn === "cpu" ? state.cpu : state.human;
    var prefix = state.turn === "cpu" ? "CPU" : "You";
    if (isFiveToDie(state.dice) && activePlayer.scores.fiveToDie === 50) {
      state.lastMessage = state.turn === "cpu"
        ? "CPU rolled a Bonus Five-to-Die! (+100)"
        : "Bonus Five-to-Die! +100 bonus when you score this turn.";
    } else if (isFiveToDie(state.dice) && activePlayer.scores.fiveToDie === null) {
      state.lastMessage = state.turn === "cpu"
        ? "CPU rolled a FIVE-TO-DIE!"
        : "FIVE-TO-DIE! Score it for 50 points.";
    } else if (state.rollsLeft === 0) {
      state.lastMessage = state.turn === "cpu"
        ? "CPU is out of rolls \u2014 choosing a category\u2026"
        : "No rolls left \u2014 pick a category to score.";
    } else {
      state.lastMessage = state.turn === "cpu"
        ? "CPU rolled " + state.dice.join(", ") + "."
        : "Click dice to hold, roll again, or pick a category.";
    }
    void prefix;

    saveState();

    var canAnimate = !prefersReducedMotion() &&
      dieButtons[0] &&
      typeof dieButtons[0].animate === "function";

    if (!canAnimate) {
      isRolling = false;
      render();
      if (onDone) onDone();
      return;
    }

    isRolling = true;
    render();
    animateThrow(rollingIndices, startPositions, layout, onDone);
  }

  function animateThrow(indices, startPositions, layout, onDone) {
    var maxEnd = 0;
    var token = turnToken;

    indices.forEach(function (idx, order) {
      var btn = dieButtons[idx];
      var start = startPositions[idx];
      var target = scatterToPixels(state.scatter[idx], layout);
      var delay = order * 34;
      var duration = 430 + (order % 3) * 45;
      var spinDir = Math.random() < 0.5 ? -1 : 1;
      var spin = spinDir * (240 + Math.round(Math.random() * 180));

      var midX = Math.round(start.x + (target.x - start.x) * 0.56);
      var midY = Math.round(Math.min(start.y, target.y) - Math.max(18, layout.dieSize * 0.35));
      if (midY < 4) midY = 4;

      var settleX = Math.round(target.x + (target.x - midX) * 0.08);
      var settleY = Math.round(target.y + (target.y - midY) * 0.06);

      btn.classList.add("is-rolling");
      btn.style.transform = formatTransform(target);

      btn.animate(
        [
          { transform: formatTransform(start, 1), offset: 0 },
          { transform: formatTransform({ x: midX, y: midY, rot: Math.round(spin * 0.55) }, 1.12), offset: 0.48 },
          { transform: formatTransform({ x: settleX, y: settleY, rot: target.rot + spinDir * 10 }, 0.96), offset: 0.82 },
          { transform: formatTransform(target, 1), offset: 1 }
        ],
        {
          duration: duration,
          delay: delay,
          easing: "cubic-bezier(0.2, 0.75, 0.3, 1)",
          fill: "backwards"
        }
      );

      var finalFace = state.dice[idx];
      for (var step = 0; step < 3; step++) {
        (function (b, fDelay) {
          var t = setTimeout(function () {
            if (token !== turnToken) return;
            setDieFace(b, 1 + Math.floor(Math.random() * 6));
          }, fDelay);
          faceTimers.push(t);
        })(btn, delay + Math.round(duration * (0.14 + step * 0.2)));
      }
      var landFaceTimer = setTimeout(function () {
        if (token !== turnToken) return;
        setDieFace(btn, finalFace);
      }, delay + Math.round(duration * 0.78));
      faceTimers.push(landFaceTimer);

      var endAt = delay + duration;
      if (endAt > maxEnd) maxEnd = endAt;
    });

    rollFinishTimer = setTimeout(function () {
      rollFinishTimer = null;
      if (token !== turnToken) return;
      isRolling = false;
      for (var i = 0; i < 5; i++) {
        dieButtons[i].classList.remove("is-rolling");
        setDieFace(dieButtons[i], state.dice[i]);
      }
      render();
      if (onDone) onDone();
    }, maxEnd + 20);
  }

  /* ---- Human actions ---- */
  function rollHumanDice() {
    if (state.turn !== "human" || isRolling || isGameOver() || state.rollsLeft <= 0) return;
    disarmReset();
    performRoll(null);
  }

  function toggleHold(idx) {
    if (state.turn !== "human" || isRolling || !state.hasRolled || isGameOver()) return;
    disarmReset();
    state.held[idx] = !state.held[idx];
    saveState();
    render();
  }

  function scoreHumanCategory(key) {
    if (state.turn !== "human" || isRolling || !state.hasRolled || state.human.scores[key] !== null) return;
    var rules = getAllowedForPlayer(state.human, state.dice, true);
    if (!rules.allowed[key]) return;
    disarmReset();

    var pts = calculateScore(key, state.dice, rules.jokerActive);
    if (rules.jokerActive) state.human.fiveToDieBonuses++;
    state.human.scores[key] = pts;
    lastScoredCell = { player: "human", key: key };

    var msg = "You scored " + pts + " in " + CAT_BY_KEY[key].name;
    if (rules.jokerActive) msg += " (+100 Five-to-Die bonus)";
    state.held = [false, false, false, false, false];
    state.hasRolled = false;
    state.rollsLeft = 3;
    state.turn = "cpu";
    state.lastMessage = msg + ". CPU's turn\u2026";

    saveState();
    render();
    startCpuTurn();
  }

  /* ---- Automatic paced CPU turn ---- */
  function startCpuTurn() {
    if (state.turn !== "cpu" || isGameOver()) return;
    scheduleCpu(function () {
      if (state.turn !== "cpu" || isGameOver()) return;
      if (!state.hasRolled) {
        cpuDoRoll();
      } else {
        cpuEvaluateAndAct();
      }
    }, CPU_DELAY.beforeFirstRoll);
  }

  function cpuDoRoll() {
    if (state.turn !== "cpu" || isGameOver() || state.rollsLeft <= 0) return;
    state.lastMessage = "CPU rolls\u2026";
    render();
    performRoll(function () {
      scheduleCpu(cpuEvaluateAndAct, CPU_DELAY.afterRoll);
    });
  }

  function cpuEvaluateAndAct() {
    if (state.turn !== "cpu" || isGameOver()) return;
    var move = cpuChooseMove(state.dice, state.rollsLeft, state.cpu, state.human);

    if (move.action === "score" || state.rollsLeft <= 0) {
      var chosenKey = move.action === "score"
        ? move.key
        : cpuChooseMove(state.dice, 0, state.cpu, state.human).key;
      var rules = getAllowedForPlayer(state.cpu, state.dice, true);
      var pts = calculateScore(chosenKey, state.dice, rules.jokerActive);
      var note = "CPU scores " + pts + " in " + CAT_BY_KEY[chosenKey].name;
      if (rules.jokerActive) note += " (+100 bonus!)";
      if (roundsScored(state.cpu) === 12) {
        var humanTotal = computeTotals(state.human).grandTotal;
        var cpuFinal = computeTotals(state.cpu).grandTotal + pts + (rules.jokerActive ? 100 : 0);
        if (cpuFinal > humanTotal && state.cpu.scores[chosenKey] === null) {
          note += " to take the win";
        }
      }
      state.lastMessage = note + "\u2026";
      render();
      scheduleCpu(function () {
        cpuCommitScore(chosenKey);
      }, CPU_DELAY.beforeScore);
      return;
    }

    // Apply hold/release transitions one die at a time so the human can follow every pick.
    var changes = [];
    for (var i = 0; i < 5; i++) {
      if (state.held[i] !== move.mask[i]) {
        changes.push({ idx: i, hold: move.mask[i] });
      }
    }

    var heldFaces = [];
    for (var f = 0; f < 5; f++) {
      if (move.mask[f]) heldFaces.push(state.dice[f]);
    }
    heldFaces.sort(function (a, b) { return a - b; });
    state.lastMessage = heldFaces.length > 0
      ? "CPU holds " + heldFaces.join(", ") + " and rerolls\u2026"
      : "CPU rerolls all five dice\u2026";
    render();

    if (changes.length === 0) {
      scheduleCpu(cpuDoRoll, CPU_DELAY.beforeNextRoll);
      return;
    }

    changes.forEach(function (ch, step) {
      scheduleCpu(function () {
        state.held[ch.idx] = ch.hold;
        saveState();
        render();
      }, (step + 1) * CPU_DELAY.holdEach);
    });

    scheduleCpu(cpuDoRoll, changes.length * CPU_DELAY.holdEach + CPU_DELAY.beforeNextRoll);
  }

  function cpuCommitScore(key) {
    if (state.turn !== "cpu" || isGameOver()) return;
    var rules = getAllowedForPlayer(state.cpu, state.dice, true);
    var pts = calculateScore(key, state.dice, rules.jokerActive);
    if (rules.jokerActive) state.cpu.fiveToDieBonuses++;
    state.cpu.scores[key] = pts;
    lastScoredCell = { player: "cpu", key: key };

    state.held = [false, false, false, false, false];
    state.hasRolled = false;

    if (isGameOver()) {
      var hTotals = computeTotals(state.human);
      var cTotals = computeTotals(state.cpu);
      if (bestScore === null || hTotals.grandTotal > bestScore) {
        bestScore = hTotals.grandTotal;
        newBestAchieved = true;
        saveBest(bestScore);
      } else {
        newBestAchieved = false;
      }
      state.rollsLeft = 0;
      if (hTotals.grandTotal > cTotals.grandTotal) {
        state.lastMessage = "You win " + hTotals.grandTotal + " to " + cTotals.grandTotal + "!";
      } else if (cTotals.grandTotal > hTotals.grandTotal) {
        state.lastMessage = "CPU wins " + cTotals.grandTotal + " to " + hTotals.grandTotal + ".";
      } else {
        state.lastMessage = "Tie game at " + hTotals.grandTotal + "!";
      }
      saveState();
      render();
      return;
    }

    var nextRound = roundsScored(state.human) + 1;
    var msg = "CPU scored " + pts + " in " + CAT_BY_KEY[key].name;
    if (rules.jokerActive) msg += " (+100 bonus)";
    state.rollsLeft = 3;
    state.turn = "human";
    state.lastMessage = msg + ". Your turn \u2014 roll for round " + nextRound + ".";

    saveState();
    render();
  }

  function resetGame() {
    clearCpuTimers();
    clearRollTimers();
    isRolling = false;
    lastScoredCell = null;
    disarmReset();
    newBestAchieved = false;
    state = freshState();
    saveState();
    render();
    applyFieldGeometry();
  }

  function handleNewGameClick() {
    var totalMoves = roundsScored(state.human) + roundsScored(state.cpu);
    var inProgress = (totalMoves > 0 || state.hasRolled) && !isGameOver();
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

  /* ---- Render ---- */
  function render() {
    var isOver = isGameOver();
    var isCpuTurn = !isOver && state.turn === "cpu";
    var hTotals = computeTotals(state.human);
    var cTotals = computeTotals(state.cpu);
    var roundNum = Math.min(13, roundsScored(state.human) + 1);

    if (roundEl) roundEl.textContent = isOver ? "Done" : roundNum + " / 13";
    if (scoreHumanTopEl) scoreHumanTopEl.textContent = String(hTotals.grandTotal);
    if (scoreCpuTopEl) scoreCpuTopEl.textContent = String(cTotals.grandTotal);
    if (bestEl) bestEl.textContent = bestScore === null ? "\u2014" : String(bestScore);

    if (trayEl) {
      trayEl.classList.toggle("is-cpu-turn", isCpuTurn);
      trayEl.classList.toggle("is-game-over", isOver);
    }
    if (turnBadgeEl) {
      turnBadgeEl.textContent = isOver ? "Finished" : (isCpuTurn ? "CPU's turn" : "Your turn");
      turnBadgeEl.classList.toggle("is-cpu", isCpuTurn);
      turnBadgeEl.classList.toggle("is-human", !isCpuTurn);
    }
    if (trayHintEl) {
      trayHintEl.textContent = isOver
        ? "Final board"
        : (isCpuTurn ? "Watching CPU play" : "Click dice to hold");
    }

    if (colHumanEl) colHumanEl.classList.toggle("is-active", !isOver && !isCpuTurn);
    if (colCpuEl) colCpuEl.classList.toggle("is-active", isCpuTurn);

    if (isOver) {
      rollsBadgeEl.textContent = "Game over";
      rollsBadgeEl.classList.add("is-empty");
    } else {
      rollsBadgeEl.textContent = state.rollsLeft + (state.rollsLeft === 1 ? " roll left" : " rolls left");
      rollsBadgeEl.classList.toggle("is-empty", state.rollsLeft === 0);
    }

    var hRules = getAllowedForPlayer(state.human, state.dice, state.hasRolled && state.turn === "human");
    var cRules = getAllowedForPlayer(state.cpu, state.dice, state.hasRolled && state.turn === "cpu");

    statusEl.textContent = isRolling
      ? (isCpuTurn ? "CPU rolls\u2026" : "Rolling\u2026")
      : state.lastMessage;
    statusEl.classList.toggle("is-joker", !isRolling && (hRules.jokerActive || cRules.jokerActive));

    var canHumanRoll = !isOver && !isCpuTurn && !isRolling && state.rollsLeft > 0;
    rollBtn.disabled = !canHumanRoll;
    if (isOver) {
      rollBtn.textContent = "Game complete";
    } else if (isCpuTurn) {
      rollBtn.textContent = "CPU is playing\u2026";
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
      if (!isRolling) setDieFace(btn, state.dice[i]);
      var held = state.hasRolled && state.held[i];
      btn.classList.toggle("is-held", held);
      btn.disabled = isCpuTurn || !state.hasRolled || isOver || isRolling;
      btn.setAttribute("aria-pressed", held ? "true" : "false");
      btn.setAttribute(
        "aria-label",
        "Die " + (i + 1) + ", value " + state.dice[i] +
          (state.hasRolled
            ? (held ? ", held behind line" : (isCpuTurn ? "" : ". Click to hold"))
            : "")
      );
    }

    positionDice();

    renderColumn("human", state.human, humanCells, hRules, !isOver && !isCpuTurn && state.hasRolled && !isRolling);
    renderColumn("cpu", state.cpu, cpuCells, cRules, !isOver && isCpuTurn && state.hasRolled && !isRolling);

    // Clear the flash flag after applying the animation class once.
    lastScoredCell = null;

    // Upper progress & summary rows
    updateProgress(hTotals.upper, upperProgHumanEl, upperProgTextHumanEl);
    updateProgress(cTotals.upper, upperProgCpuEl, upperProgTextCpuEl);

    setSumCell(upperSubtotalHumanEl, String(hTotals.upper), false);
    setSumCell(upperSubtotalCpuEl, String(cTotals.upper), false);
    setSumCell(upperBonusHumanEl, hTotals.upperBonus > 0 ? "+35" : "0", hTotals.upperBonus > 0);
    setSumCell(upperBonusCpuEl, cTotals.upperBonus > 0 ? "+35" : "0", cTotals.upperBonus > 0);
    setSumCell(ftdBonusHumanEl, hTotals.fiveToDieBonusPoints > 0 ? "+" + hTotals.fiveToDieBonusPoints : "0", hTotals.fiveToDieBonusPoints > 0);
    setSumCell(ftdBonusCpuEl, cTotals.fiveToDieBonusPoints > 0 ? "+" + cTotals.fiveToDieBonusPoints : "0", cTotals.fiveToDieBonusPoints > 0);
    setSumCell(lowerSubtotalHumanEl, String(hTotals.lower + hTotals.fiveToDieBonusPoints), false);
    setSumCell(lowerSubtotalCpuEl, String(cTotals.lower + cTotals.fiveToDieBonusPoints), false);
    setSumCell(grandTotalHumanEl, String(hTotals.grandTotal), false);
    setSumCell(grandTotalCpuEl, String(cTotals.grandTotal), false);

    gameoverEl.hidden = !isOver;
    if (isOver) {
      if (gameoverTitleEl) {
        if (hTotals.grandTotal > cTotals.grandTotal) gameoverTitleEl.textContent = "You win!";
        else if (cTotals.grandTotal > hTotals.grandTotal) gameoverTitleEl.textContent = "CPU wins";
        else gameoverTitleEl.textContent = "It\u2019s a tie!";
      }
      if (finalHumanEl) finalHumanEl.textContent = String(hTotals.grandTotal);
      if (finalCpuEl) finalCpuEl.textContent = String(cTotals.grandTotal);
      if (newBestEl) newBestEl.hidden = !newBestAchieved;
      if (gameoverDetailEl) {
        var hPart = "You: " + (hTotals.upperBonus > 0 ? "+35 upper" : "no upper bonus");
        var cPart = "CPU: " + (cTotals.upperBonus > 0 ? "+35 upper" : "no upper bonus");
        if (state.human.fiveToDieBonuses > 0) hPart += ", +" + (state.human.fiveToDieBonuses * 100) + " FtD";
        if (state.cpu.fiveToDieBonuses > 0) cPart += ", +" + (state.cpu.fiveToDieBonuses * 100) + " FtD";
        gameoverDetailEl.textContent = hPart + " \u2022 " + cPart;
      }
    }
  }

  function renderColumn(who, player, cellMap, rules, showPreviews) {
    var bestPreview = 0;
    if (showPreviews) {
      ALL_CATEGORIES.forEach(function (cat) {
        if (player.scores[cat.key] === null && rules.allowed[cat.key]) {
          var p = calculateScore(cat.key, state.dice, rules.jokerActive);
          if (p > bestPreview) bestPreview = p;
        }
      });
    }

    ALL_CATEGORIES.forEach(function (cat) {
      var cell = cellMap[cat.key];
      var valEl = cell.querySelector(".ftd-cell-val");
      var saved = player.scores[cat.key];
      var justScored = lastScoredCell && lastScoredCell.player === who && lastScoredCell.key === cat.key;

      cell.classList.remove("is-scored", "is-preview", "is-zero", "is-idle", "is-blocked", "is-best-preview", "is-joker-pick");
      if (justScored) {
        cell.classList.remove("is-just-scored");
        void cell.offsetWidth;
        cell.classList.add("is-just-scored");
      }

      if (saved !== null) {
        if (who === "human") cell.disabled = true;
        cell.classList.add("is-scored");
        valEl.textContent = String(saved);
        cell.setAttribute("aria-label", (who === "human" ? "Your " : "CPU ") + cat.name + ", scored " + saved);
      } else if (showPreviews) {
        if (rules.allowed[cat.key]) {
          var preview = calculateScore(cat.key, state.dice, rules.jokerActive);
          if (who === "human") cell.disabled = false;
          cell.classList.add("is-preview");
          if (preview === 0) cell.classList.add("is-zero");
          else if (rules.jokerActive && (cat.key === "fullHouse" || cat.key === "smallStraight" || cat.key === "largeStraight")) {
            cell.classList.add("is-joker-pick");
          } else if (who === "human" && preview === bestPreview && bestPreview > 0) {
            cell.classList.add("is-best-preview");
          }
          valEl.textContent = preview > 0 ? "+" + preview : "0";
          cell.setAttribute("aria-label", (who === "human" ? "Score " : "CPU option ") + preview + " in " + cat.name);
        } else {
          if (who === "human") cell.disabled = true;
          cell.classList.add("is-blocked");
          valEl.textContent = "\u2014";
          cell.setAttribute("aria-label", cat.name + " unavailable due to Joker rule");
        }
      } else {
        if (who === "human") cell.disabled = true;
        cell.classList.add("is-idle");
        valEl.textContent = "\u2014";
        cell.setAttribute("aria-label", (who === "human" ? "Your " : "CPU ") + cat.name + ", open");
      }
    });
  }

  function updateProgress(upper, barEl, textEl) {
    var pct = Math.min(100, Math.round((upper / 63) * 100));
    if (barEl && barEl.style) barEl.style.width = pct + "%";
    if (textEl) textEl.textContent = upper >= 63 ? upper + " \u2713" : upper + "/63";
  }

  function setSumCell(el, text, earned) {
    if (!el) return;
    el.textContent = text;
    if (el.classList) el.classList.toggle("is-earned", earned);
  }

  /* ---- Events ---- */
  rollBtn.addEventListener("click", rollHumanDice);
  if (newGameBtn) newGameBtn.addEventListener("click", handleNewGameClick);
  if (playAgainBtn) playAgainBtn.addEventListener("click", resetGame);

  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (state.turn !== "human" || isRolling || isGameOver()) return;

    if (e.key >= "1" && e.key <= "5") {
      if (state.hasRolled) {
        e.preventDefault();
        toggleHold(parseInt(e.key, 10) - 1);
      }
      return;
    }

    if (e.key === "r" || e.key === "R") {
      if (state.rollsLeft > 0) {
        e.preventDefault();
        rollHumanDice();
      }
      return;
    }

    if (e.key === " " && tag !== "button" && tag !== "a") {
      if (state.rollsLeft > 0) {
        e.preventDefault();
        rollHumanDice();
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

  // If the page was reloaded mid-CPU-turn, resume automatically.
  if (state.turn === "cpu" && !isGameOver()) {
    startCpuTurn();
  }
})();
