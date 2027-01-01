(function () {
  "use strict";

  var STATE_KEY = "arcade-checkers-state";
  var STATS_KEY = "arcade-checkers-stats";

  var EMPTY = 0;
  var BM = 1;  // Black man (moves +1 row, starts rows 0..2, kings at row 7)
  var BK = 2;  // Black king
  var RM = -1; // Red man   (moves -1 row, starts rows 5..7, kings at row 0)
  var RK = -2; // Red king

  var SIDE_BLACK = 1;
  var SIDE_RED = -1;

  var MAX_QUIET_PLIES = 80; // 40-move rule without capture or man move
  var INF = 1000000;
  var WIN_SCORE = 500000;
  var MAX_SEARCH_PLY = 48;

  var AI_TIME_BUDGET_MS = 650;
  var AI_MAX_DEPTH = 16;
  var CPU_DELAY_BEFORE_MOVE = 260;
  var CPU_HOP_DURATION = 260;
  var CPU_HOP_PAUSE = 110;
  var HUMAN_HOP_DURATION = 190;

  // Direction arrays: [dr, dc]
  var DIRS_BLACK = [[1, -1], [1, 1]];
  var DIRS_RED = [[-1, -1], [-1, 1]];
  var DIRS_ALL = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

  // Precomputed dark square index map (0..31) for compact Zobrist & fast iteration.
  var DARK_SQ = [];
  var SQ_TO_DARK = new Int8Array(64);
  SQ_TO_DARK.fill(-1);
  (function () {
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        if ((r + c) % 2 === 1) {
          var sq = r * 8 + c;
          SQ_TO_DARK[sq] = DARK_SQ.length;
          DARK_SQ.push(sq);
        }
      }
    }
  })();

  // Precomputed neighbor tables for all 64 squares (avoid bounds arithmetic in hot loops).
  var STEP_TABLE = new Array(64);
  (function () {
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var sq = r * 8 + c;
        var list = [];
        for (var d = 0; d < 4; d++) {
          var dr = DIRS_ALL[d][0];
          var dc = DIRS_ALL[d][1];
          var nr = r + dr;
          var nc = c + dc;
          var jr = r + dr * 2;
          var jc = c + dc * 2;
          list.push({
            dr: dr,
            dc: dc,
            step: (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) ? (nr * 8 + nc) : -1,
            jump: (jr >= 0 && jr < 8 && jc >= 0 && jc < 8) ? (jr * 8 + jc) : -1
          });
        }
        STEP_TABLE[sq] = list;
      }
    }
  })();

  // Center control tables indexed by square (0..63), dark squares only.
  var CENTER_BONUS = new Int8Array(64);
  (function () {
    for (var i = 0; i < DARK_SQ.length; i++) {
      var sq = DARK_SQ[i];
      var r = sq >> 3;
      var c = sq & 7;
      var distR = Math.abs(r - 3.5);
      var distC = Math.abs(c - 3.5);
      if (distR <= 0.6 && distC <= 1.6) CENTER_BONUS[sq] = 10;
      else if (distR <= 1.6 && distC <= 1.6) CENTER_BONUS[sq] = 6;
      else if (distR <= 1.6 && distC <= 2.6) CENTER_BONUS[sq] = 3;
      else if (c === 0 || c === 7) CENTER_BONUS[sq] = 2;
    }
  })();

  // Advancement bonus for men (distance traveled from own home row: 0..6).
  var ADV_BONUS = [0, 3, 6, 11, 18, 28, 42, 0];

  /* ---- Zobrist Hashing (two 32-bit ints, zero BigInt overhead) ---- */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (t ^ (t >>> 14)) >>> 0;
    };
  }

  var Z_HI = new Uint32Array(4 * 32);
  var Z_LO = new Uint32Array(4 * 32);
  var Z_TURN_HI = 0;
  var Z_TURN_LO = 0;
  (function initZobrist() {
    var rng = mulberry32(0xC43C4E55);
    for (var i = 0; i < 4 * 32; i++) {
      Z_HI[i] = rng();
      Z_LO[i] = rng();
    }
    Z_TURN_HI = rng();
    Z_TURN_LO = rng();
  })();

  function pieceSlot(p) {
    if (p === BM) return 0;
    if (p === BK) return 1;
    if (p === RM) return 2;
    return 3;
  }

  function hashBoard(board, turn) {
    var hi = turn === SIDE_BLACK ? Z_TURN_HI : 0;
    var lo = turn === SIDE_BLACK ? Z_TURN_LO : 0;
    for (var i = 0; i < 32; i++) {
      var sq = DARK_SQ[i];
      var p = board[sq];
      if (p !== EMPTY) {
        var idx = pieceSlot(p) * 32 + i;
        hi ^= Z_HI[idx];
        lo ^= Z_LO[idx];
      }
    }
    return { hi: hi >>> 0, lo: lo >>> 0 };
  }

  function hashKeyString(hi, lo) {
    return (hi >>> 0).toString(16) + ":" + (lo >>> 0).toString(16);
  }

  /* ---- Transposition Table ---- */
  var TT_BITS = 17; // 131,072 entries (compact & fast on mobile and desktop)
  var TT_SIZE = 1 << TT_BITS;
  var TT_MASK = TT_SIZE - 1;
  var TT_EXACT = 1;
  var TT_LOWER = 2;
  var TT_UPPER = 3;

  var ttKeyHi = new Uint32Array(TT_SIZE);
  var ttKeyLo = new Uint32Array(TT_SIZE);
  var ttScore = new Int32Array(TT_SIZE);
  var ttMove = new Int32Array(TT_SIZE); // encoded (from << 6) | to
  var ttDepth = new Int8Array(TT_SIZE);
  var ttFlag = new Uint8Array(TT_SIZE);
  var ttAge = new Uint8Array(TT_SIZE);
  var currentTTAge = 0;

  function encodeMoveKey(from, to) {
    return ((from & 63) << 6) | (to & 63);
  }

  function clearTTForSearch() {
    currentTTAge = (currentTTAge + 1) & 255;
    if (currentTTAge === 0) {
      ttFlag.fill(0);
      ttAge.fill(0);
      currentTTAge = 1;
    }
  }

  /* ---- Core rules helpers ---- */
  function initialBoard() {
    var b = new Int8Array(64);
    for (var i = 0; i < 32; i++) {
      var sq = DARK_SQ[i];
      var r = sq >> 3;
      if (r < 3) b[sq] = BM;
      else if (r > 4) b[sq] = RM;
    }
    return b;
  }

  function cloneBoard(b) {
    var copy = new Int8Array(64);
    copy.set(b);
    return copy;
  }

  function sideSign(sideStr) {
    return sideStr === "red" ? SIDE_RED : SIDE_BLACK;
  }

  function sideName(sign) {
    return sign === SIDE_BLACK ? "Black" : "Red";
  }

  function isKing(p) {
    return p === BK || p === RK;
  }

  function isPromoRow(side, sq) {
    var r = sq >> 3;
    return (side === SIDE_BLACK && r === 7) || (side === SIDE_RED && r === 0);
  }

  function allowedDirIndices(p) {
    if (p === BM) return [2, 3]; // +1 row: [1,-1], [1,1]
    if (p === RM) return [0, 1]; // -1 row: [-1,-1], [-1,1]
    return [0, 1, 2, 3];
  }

  function immediateJumpsFrom(board, sq) {
    var p = board[sq];
    if (p === EMPTY) return [];
    var side = p > 0 ? SIDE_BLACK : SIDE_RED;
    var dirs = allowedDirIndices(p);
    var table = STEP_TABLE[sq];
    var out = [];
    for (var i = 0; i < dirs.length; i++) {
      var info = table[dirs[i]];
      if (info.jump === -1) continue;
      var mid = info.step;
      var midP = board[mid];
      if (midP !== EMPTY && (midP > 0 ? SIDE_BLACK : SIDE_RED) === -side && board[info.jump] === EMPTY) {
        out.push({ from: sq, over: mid, to: info.jump });
      }
    }
    return out;
  }

  function immediateQuietFrom(board, sq) {
    var p = board[sq];
    if (p === EMPTY) return [];
    var dirs = allowedDirIndices(p);
    var table = STEP_TABLE[sq];
    var out = [];
    for (var i = 0; i < dirs.length; i++) {
      var info = table[dirs[i]];
      if (info.step !== -1 && board[info.step] === EMPTY) {
        out.push({ from: sq, to: info.step });
      }
    }
    return out;
  }

  function hasAnyJump(board, side) {
    for (var i = 0; i < 32; i++) {
      var sq = DARK_SQ[i];
      var p = board[sq];
      if (p === EMPTY || (p > 0 ? SIDE_BLACK : SIDE_RED) !== side) continue;
      var dirs = allowedDirIndices(p);
      var table = STEP_TABLE[sq];
      for (var d = 0; d < dirs.length; d++) {
        var info = table[dirs[d]];
        if (info.jump === -1) continue;
        var midP = board[info.step];
        if (midP !== EMPTY && (midP > 0 ? SIDE_BLACK : SIDE_RED) === -side && board[info.jump] === EMPTY) {
          return true;
        }
      }
    }
    return false;
  }

  /* Returns step options for UI highlighting & click validation. */
  function getUiLegalOptions(board, turn, chainSq) {
    var jumpsBySq = {};
    var quietBySq = {};
    var mustJump = false;

    if (chainSq !== null) {
      var chainJumps = immediateJumpsFrom(board, chainSq);
      if (chainJumps.length > 0) {
        jumpsBySq[chainSq] = chainJumps;
      }
      return {
        mustJump: true,
        locked: true,
        movableSquares: chainJumps.length > 0 ? [chainSq] : [],
        movesBySq: jumpsBySq
      };
    }

    for (var i = 0; i < 32; i++) {
      var sq = DARK_SQ[i];
      var p = board[sq];
      if (p === EMPTY || (p > 0 ? SIDE_BLACK : SIDE_RED) !== turn) continue;
      var js = immediateJumpsFrom(board, sq);
      if (js.length > 0) {
        mustJump = true;
        jumpsBySq[sq] = js;
      } else if (!mustJump) {
        var qs = immediateQuietFrom(board, sq);
        if (qs.length > 0) quietBySq[sq] = qs;
      }
    }

    var activeMap = mustJump ? jumpsBySq : quietBySq;
    var movable = Object.keys(activeMap).map(function (k) { return parseInt(k, 10); });
    return {
      mustJump: mustJump,
      locked: false,
      movableSquares: movable,
      movesBySq: activeMap
    };
  }

  /* Full-turn move generator for AI & legal-move / game-over checks.
     Each move: { from, to, path: [sq...], caps: [sq...], promotes: bool, isJump: bool, isMan: bool } */
  function generateMoves(board, side) {
    var jumps = [];
    for (var i = 0; i < 32; i++) {
      var sq = DARK_SQ[i];
      var p = board[sq];
      if (p === EMPTY || (p > 0 ? SIDE_BLACK : SIDE_RED) !== side) continue;
      expandJumps(board, side, sq, p, [sq], [], jumps);
    }
    if (jumps.length > 0) return jumps;

    var quiets = [];
    for (var j = 0; j < 32; j++) {
      var qsq = DARK_SQ[j];
      var qp = board[qsq];
      if (qp === EMPTY || (qp > 0 ? SIDE_BLACK : SIDE_RED) !== side) continue;
      var dirs = allowedDirIndices(qp);
      var table = STEP_TABLE[qsq];
      for (var d = 0; d < dirs.length; d++) {
        var info = table[dirs[d]];
        if (info.step !== -1 && board[info.step] === EMPTY) {
          var promos = !isKing(qp) && isPromoRow(side, info.step);
          quiets.push({
            from: qsq,
            to: info.step,
            path: [qsq, info.step],
            caps: [],
            promotes: promos,
            isJump: false,
            isMan: !isKing(qp)
          });
        }
      }
    }
    return quiets;
  }

  function expandJumps(board, side, sq, piece, path, caps, out) {
    var dirs = allowedDirIndices(piece);
    var table = STEP_TABLE[sq];
    var foundNext = false;

    for (var d = 0; d < dirs.length; d++) {
      var info = table[dirs[d]];
      if (info.jump === -1) continue;
      var mid = info.step;
      var to = info.jump;
      var midP = board[mid];
      if (midP === EMPTY || (midP > 0 ? SIDE_BLACK : SIDE_RED) !== -side || board[to] !== EMPTY) {
        continue;
      }

      foundNext = true;
      var origStart = board[sq];
      board[sq] = EMPTY;
      board[mid] = EMPTY;
      board[to] = origStart;
      path.push(to);
      caps.push(mid);

      // Standard American checkers: crowning ends the jump turn immediately.
      if (!isKing(origStart) && isPromoRow(side, to)) {
        out.push({
          from: path[0],
          to: to,
          path: path.slice(),
          caps: caps.slice(),
          promotes: true,
          isJump: true,
          isMan: true
        });
      } else {
        expandJumps(board, side, to, origStart, path, caps, out);
      }

      path.pop();
      caps.pop();
      board[to] = EMPTY;
      board[mid] = midP;
      board[sq] = origStart;
    }

    if (!foundNext && caps.length > 0) {
      out.push({
        from: path[0],
        to: sq,
        path: path.slice(),
        caps: caps.slice(),
        promotes: false,
        isJump: true,
        isMan: !isKing(piece)
      });
    }
  }

  function countPieces(board) {
    var bm = 0, bk = 0, rm = 0, rk = 0;
    for (var i = 0; i < 32; i++) {
      var p = board[DARK_SQ[i]];
      if (p === BM) bm++;
      else if (p === BK) bk++;
      else if (p === RM) rm++;
      else if (p === RK) rk++;
    }
    return {
      bm: bm, bk: bk, rm: rm, rk: rk,
      black: bm + bk,
      red: rm + rk,
      total: bm + bk + rm + rk
    };
  }

  /* Fast in-place make/unmake for search (returns undo record). */
  function makeMove(board, mv, hi, lo) {
    var fromP = board[mv.from];
    var fromD = SQ_TO_DARK[mv.from];
    var toD = SQ_TO_DARK[mv.to];
    var oldSlot = pieceSlot(fromP) * 32 + fromD;
    hi ^= Z_HI[oldSlot];
    lo ^= Z_LO[oldSlot];

    board[mv.from] = EMPTY;
    var capturedPieces = null;
    if (mv.caps.length > 0) {
      capturedPieces = new Int8Array(mv.caps.length);
      for (var i = 0; i < mv.caps.length; i++) {
        var csq = mv.caps[i];
        var cp = board[csq];
        capturedPieces[i] = cp;
        var cSlot = pieceSlot(cp) * 32 + SQ_TO_DARK[csq];
        hi ^= Z_HI[cSlot];
        lo ^= Z_LO[cSlot];
        board[csq] = EMPTY;
      }
    }

    var newP = mv.promotes ? (fromP > 0 ? BK : RK) : fromP;
    board[mv.to] = newP;
    var newSlot = pieceSlot(newP) * 32 + toD;
    hi ^= Z_HI[newSlot];
    lo ^= Z_LO[newSlot];

    hi ^= Z_TURN_HI;
    lo ^= Z_TURN_LO;

    return {
      fromP: fromP,
      capturedPieces: capturedPieces,
      hi: hi >>> 0,
      lo: lo >>> 0
    };
  }

  function unmakeMove(board, mv, undo) {
    board[mv.to] = EMPTY;
    board[mv.from] = undo.fromP;
    if (mv.caps.length > 0) {
      for (var i = 0; i < mv.caps.length; i++) {
        board[mv.caps[i]] = undo.capturedPieces[i];
      }
    }
  }

  /* ---- Strong American Checkers Evaluation ---- */
  function evaluateBoard(board, side) {
    var bm = 0, bk = 0, rm = 0, rk = 0;
    var score = 0; // from Black's perspective (+ favours Black, - favours Red)

    // Track back-row guards and piece coordinates for endgame chase.
    var bBackGuards = 0;
    var rBackGuards = 0;
    var bMob = 0;
    var rMob = 0;
    var bSupp = 0;
    var rSupp = 0;
    var bPassed = 0;
    var rPassed = 0;

    // Collect king/piece coords only needed in sparse endgames.
    var totalPieces = 0;
    for (var ti = 0; ti < 32; ti++) {
      if (board[DARK_SQ[ti]] !== EMPTY) totalPieces++;
    }
    var endgame = totalPieces <= 8;
    var kingValue = totalPieces <= 6 ? 190 : (totalPieces <= 10 ? 182 : 172);
    var manValue = 100;

    var bCoords = null;
    var rCoords = null;
    if (endgame) {
      bCoords = [];
      rCoords = [];
    }

    for (var i = 0; i < 32; i++) {
      var sq = DARK_SQ[i];
      var p = board[sq];
      if (p === EMPTY) continue;

      var r = sq >> 3;
      var c = sq & 7;
      var table = STEP_TABLE[sq];

      if (p > 0) {
        if (endgame) bCoords.push({ r: r, c: c, king: p === BK });
        if (p === BM) {
          bm++;
          score += manValue + ADV_BONUS[r] + CENTER_BONUS[sq];
          if (r === 0 && (c === 1 || c === 3 || c === 5)) bBackGuards++;
          // Mobility
          var t2 = table[2];
          var t3 = table[3];
          if (t2.step !== -1 && board[t2.step] === EMPTY) bMob++;
          if (t3.step !== -1 && board[t3.step] === EMPTY) bMob++;
          // Diagonal rear support (solid formation)
          var s0 = table[0].step;
          var s1 = table[1].step;
          if (r === 0 || (s0 !== -1 && board[s0] > 0) || (s1 !== -1 && board[s1] > 0)) {
            bSupp++;
          }
          // Near-promotion passed man check
          if (r >= 4 && isPassedMan(board, r, c, SIDE_BLACK)) {
            bPassed += (r - 3) * 14;
          }
        } else {
          bk++;
          score += kingValue + CENTER_BONUS[sq] * 2;
          var km = 0;
          for (var d = 0; d < 4; d++) {
            var st = table[d].step;
            if (st !== -1 && board[st] === EMPTY) km++;
          }
          bMob += km * 2;
          if (km === 0) score -= 24;
          else if (km === 1) score -= 10;
          // Slight penalty for lingering in single-corner or deep edge unless endgame
          if (!endgame && (c === 0 || c === 7)) score -= 6;
        }
      } else {
        if (endgame) rCoords.push({ r: r, c: c, king: p === RK });
        if (p === RM) {
          rm++;
          score -= manValue + ADV_BONUS[7 - r] + CENTER_BONUS[sq];
          if (r === 7 && (c === 2 || c === 4 || c === 6)) rBackGuards++;
          var rt0 = table[0];
          var rt1 = table[1];
          if (rt0.step !== -1 && board[rt0.step] === EMPTY) rMob++;
          if (rt1.step !== -1 && board[rt1.step] === EMPTY) rMob++;
          var rs2 = table[2].step;
          var rs3 = table[3].step;
          if (r === 7 || (rs2 !== -1 && board[rs2] < 0) || (rs3 !== -1 && board[rs3] < 0)) {
            rSupp++;
          }
          if (r <= 3 && isPassedMan(board, r, c, SIDE_RED)) {
            rPassed += (4 - r) * 14;
          }
        } else {
          rk++;
          score -= kingValue + CENTER_BONUS[sq] * 2;
          var rkm = 0;
          for (var rd = 0; rd < 4; rd++) {
            var rst = table[rd].step;
            if (rst !== -1 && board[rst] === EMPTY) rkm++;
          }
          rMob += rkm * 2;
          if (rkm === 0) score += 24;
          else if (rkm === 1) score += 10;
          if (!endgame && (c === 0 || c === 7)) score += 6;
        }
      }
    }

    // Immediate terminal material check
    if (bm + bk === 0) return side === SIDE_BLACK ? -WIN_SCORE : WIN_SCORE;
    if (rm + rk === 0) return side === SIDE_RED ? -WIN_SCORE : WIN_SCORE;

    // Back-row bridge retention while opponent still has un-kinged men.
    if (rm > 0) {
      if (board[1] === BM && board[5] === BM) score += 14;
      score += bBackGuards * 8;
    }
    if (bm > 0) {
      if (board[58] === RM && board[62] === RM) score -= 14;
      score -= rBackGuards * 8;
    }

    // Mobility, support, and passed-man advantages.
    score += (bMob - rMob) * 3;
    score += (bSupp - rSupp) * 4;
    score += bPassed - rPassed;

    // Trade-when-ahead / complicate-when-behind heuristic.
    var bMat = bm * manValue + bk * kingValue;
    var rMat = rm * manValue + rk * kingValue;
    var matDiff = bMat - rMat;
    if (matDiff > 60) {
      score += (12 - (rm + rk)) * 7;
    } else if (matDiff < -60) {
      score -= (12 - (bm + bk)) * 7;
    }

    // Endgame king chase: when ahead in a sparse ending, close distance to opponent pieces
    // and push losing kings away from the double corners (a1/h8 equivalents: (0,7) & (7,0)).
    if (endgame && Math.abs(matDiff) >= 60) {
      var winnerCoords = matDiff > 0 ? bCoords : rCoords;
      var loserCoords = matDiff > 0 ? rCoords : bCoords;
      var sign = matDiff > 0 ? 1 : -1;

      var minDistSum = 0;
      var edgePush = 0;
      for (var li = 0; li < loserCoords.length; li++) {
        var lp = loserCoords[li];
        var bestD = 99;
        for (var wi = 0; wi < winnerCoords.length; wi++) {
          var wp = winnerCoords[wi];
          if (!wp.king && Math.abs(matDiff) > 100) continue;
          var dist = Math.abs(wp.r - lp.r) + Math.abs(wp.c - lp.c);
          if (dist < bestD) bestD = dist;
        }
        if (bestD < 99) minDistSum += bestD;
        // Distance from center pushes losing pieces to the edge.
        edgePush += Math.abs(lp.r - 3.5) + Math.abs(lp.c - 3.5);
        // Double corners (0,7) and (7,0) are easier drawing refuges; prefer driving to single corners (0,1)/(7,6) or sides.
        if (lp.king && ((lp.r === 0 && lp.c === 7) || (lp.r === 7 && lp.c === 0))) {
          edgePush -= 2.5;
        }
      }
      score += sign * Math.round(edgePush * 4 - minDistSum * 6);
    }

    return side === SIDE_BLACK ? score : -score;
  }

  function isPassedMan(board, r, c, side) {
    var step = side === SIDE_BLACK ? 1 : -1;
    for (var nr = r + step; nr >= 0 && nr <= 7; nr += step) {
      var dist = Math.abs(nr - r);
      var minC = Math.max(0, c - dist);
      var maxC = Math.min(7, c + dist);
      for (var nc = minC; nc <= maxC; nc++) {
        if ((nr + nc) % 2 !== 1) continue;
        var p = board[nr * 8 + nc];
        if (p !== EMPTY && (p > 0 ? SIDE_BLACK : SIDE_RED) === -side) {
          return false;
        }
      }
    }
    return true;
  }

  /* ---- Move Ordering & Alpha-Beta Search ---- */
  var killerA = new Int32Array(MAX_SEARCH_PLY + 4);
  var killerB = new Int32Array(MAX_SEARCH_PLY + 4);
  var historyTable = new Int32Array(64 * 64);

  var searchDeadline = 0;
  var searchAborted = false;
  var searchNodes = 0;

  function scoreMoveForOrdering(mv, board, ttBestKey, ply) {
    var key = encodeMoveKey(mv.from, mv.to);
    if (key === ttBestKey) return 10000000;
    if (mv.isJump) {
      var capBonus = mv.caps.length * 10000;
      for (var i = 0; i < mv.caps.length; i++) {
        if (isKing(board[mv.caps[i]])) capBonus += 4000;
      }
      if (mv.promotes) capBonus += 5000;
      return 1000000 + capBonus;
    }
    if (mv.promotes) return 500000;
    if (ply < MAX_SEARCH_PLY) {
      if (key === killerA[ply]) return 300000;
      if (key === killerB[ply]) return 250000;
    }
    return historyTable[key] + CENTER_BONUS[mv.to] * 2;
  }

  function orderMoves(moves, board, ttBestKey, ply) {
    if (moves.length <= 1) return moves;
    var scored = new Array(moves.length);
    for (var i = 0; i < moves.length; i++) {
      scored[i] = { mv: moves[i], s: scoreMoveForOrdering(moves[i], board, ttBestKey, ply) };
    }
    scored.sort(function (a, b) { return b.s - a.s; });
    for (var j = 0; j < moves.length; j++) moves[j] = scored[j].mv;
    return moves;
  }

  function negamax(board, side, depth, alpha, beta, hi, lo, ply, qDepth, repMap) {
    if ((++searchNodes & 2047) === 0 && Date.now() >= searchDeadline) {
      searchAborted = true;
      return 0;
    }

    if (ply >= MAX_SEARCH_PLY) {
      return evaluateBoard(board, side);
    }

    var hKey = hashKeyString(hi, lo);
    if (ply > 0 && repMap[hKey] >= 2) {
      return 0; // Repetition draw
    }

    var ttIdx = (hi ^ (lo >>> 1)) & TT_MASK;
    var ttBestKey = -1;
    var alphaOrig = alpha;
    if (ttFlag[ttIdx] !== 0 && ttKeyHi[ttIdx] === hi && ttKeyLo[ttIdx] === lo) {
      ttBestKey = ttMove[ttIdx];
      if (ttDepth[ttIdx] >= depth && depth > 0) {
        var cached = ttScore[ttIdx];
        if (cached > WIN_SCORE - 200) cached -= ply;
        else if (cached < -WIN_SCORE + 200) cached += ply;
        var fl = ttFlag[ttIdx];
        if (fl === TT_EXACT) return cached;
        if (fl === TT_LOWER && cached >= beta) return cached;
        if (fl === TT_UPPER && cached <= alpha) return cached;
      }
    }

    var moves = generateMoves(board, side);
    if (moves.length === 0) {
      return -WIN_SCORE + ply;
    }

    // At depth 0, extend forced jumps (quiescence) to prevent horizon blunders.
    var isForcedJump = moves[0].isJump;
    if (depth <= 0 && (!isForcedJump || qDepth >= 8)) {
      return evaluateBoard(board, side);
    }

    orderMoves(moves, board, ttBestKey, ply);

    // Single forced reply extension: don't burn a ply on obvious forced jumps.
    var singleExt = (moves.length === 1 && isForcedJump && ply < 24 && qDepth < 6) ? 1 : 0;

    var bestScore = -INF;
    var bestMoveKey = encodeMoveKey(moves[0].from, moves[0].to);
    var nextRep = (repMap[hKey] || 0) + 1;
    repMap[hKey] = nextRep;

    for (var i = 0; i < moves.length; i++) {
      var mv = moves[i];
      var undo = makeMove(board, mv, hi, lo);
      var nextDepth = depth <= 0 ? 0 : depth - 1 + singleExt;
      var nextQ = depth <= 0 ? qDepth + 1 : qDepth;

      var val;
      if (depth >= 4 && i >= 4 && !mv.isJump && !mv.promotes && singleExt === 0) {
        // Gentle Late Move Reduction for quiet late moves.
        val = -negamax(board, -side, nextDepth - 1, -alpha - 1, -alpha, undo.hi, undo.lo, ply + 1, nextQ, repMap);
        if (val > alpha && !searchAborted) {
          val = -negamax(board, -side, nextDepth, -beta, -alpha, undo.hi, undo.lo, ply + 1, nextQ, repMap);
        }
      } else if (i > 0 && depth >= 3) {
        // Principal Variation Search (zero-window scout then full re-search).
        val = -negamax(board, -side, nextDepth, -alpha - 1, -alpha, undo.hi, undo.lo, ply + 1, nextQ, repMap);
        if (val > alpha && val < beta && !searchAborted) {
          val = -negamax(board, -side, nextDepth, -beta, -alpha, undo.hi, undo.lo, ply + 1, nextQ, repMap);
        }
      } else {
        val = -negamax(board, -side, nextDepth, -beta, -alpha, undo.hi, undo.lo, ply + 1, nextQ, repMap);
      }

      unmakeMove(board, mv, undo);

      if (searchAborted) {
        repMap[hKey] = nextRep - 1;
        if (repMap[hKey] === 0) delete repMap[hKey];
        return 0;
      }

      if (val > bestScore) {
        bestScore = val;
        bestMoveKey = encodeMoveKey(mv.from, mv.to);
      }
      if (val > alpha) {
        alpha = val;
      }
      if (alpha >= beta) {
        if (!mv.isJump && !mv.promotes && ply < MAX_SEARCH_PLY) {
          var mk = encodeMoveKey(mv.from, mv.to);
          if (killerA[ply] !== mk) {
            killerB[ply] = killerA[ply];
            killerA[ply] = mk;
          }
          historyTable[mk] = Math.min(200000, historyTable[mk] + depth * depth * 4);
        }
        break;
      }
    }

    repMap[hKey] = nextRep - 1;
    if (repMap[hKey] === 0) delete repMap[hKey];

    // Store in Transposition Table.
    if (depth > 0 && (ttFlag[ttIdx] === 0 || ttAge[ttIdx] !== currentTTAge || depth >= ttDepth[ttIdx])) {
      var storeScore = bestScore;
      if (storeScore > WIN_SCORE - 200) storeScore += ply;
      else if (storeScore < -WIN_SCORE + 200) storeScore -= ply;
      ttKeyHi[ttIdx] = hi;
      ttKeyLo[ttIdx] = lo;
      ttScore[ttIdx] = storeScore;
      ttMove[ttIdx] = bestMoveKey;
      ttDepth[ttIdx] = depth;
      ttAge[ttIdx] = currentTTAge;
      if (bestScore <= alphaOrig) ttFlag[ttIdx] = TT_UPPER;
      else if (bestScore >= beta) ttFlag[ttIdx] = TT_LOWER;
      else ttFlag[ttIdx] = TT_EXACT;
    }

    return bestScore;
  }

  // Opening book: strong, well-regarded American Checkers opening moves (canonical coords).
  var OPENING_BLACK = [
    [17, 26], // 9-14 (Double Corner)
    [19, 26], // 10-14 (Denny)
    [21, 28], // 11-15 (Old Fourteenth / mainstream!)
    [21, 30], // 11-16 (Bristol)
    [23, 30]  // 12-16 (Dundee)
  ];

  // After Black plays 11-15 (21->28), strong Red replies:
  var OPENING_RED_VS_21_28 = [
    [42, 35], // 22-18 (Single Corner — classic!)
    [44, 35], // 23-18 (Cross)
    [44, 37], // 23-19 (Defiance / Whilter)
    [46, 37]  // 24-19 (Second Double Corner)
  ];

  function chooseOpeningMove(moves, plyCount, lastMove) {
    if (plyCount === 0) {
      // Pick among classic strong Black openings (favoring 11-15 / 9-14 / 10-14).
      var pick = OPENING_BLACK[Math.floor(Math.random() * OPENING_BLACK.length)];
      for (var i = 0; i < moves.length; i++) {
        if (moves[i].from === pick[0] && moves[i].to === pick[1]) return moves[i];
      }
    } else if (plyCount === 1 && lastMove && lastMove.from === 21 && lastMove.to === 28) {
      var rPick = OPENING_RED_VS_21_28[Math.floor(Math.random() * OPENING_RED_VS_21_28.length)];
      for (var j = 0; j < moves.length; j++) {
        if (moves[j].from === rPick[0] && moves[j].to === rPick[1]) return moves[j];
      }
    }
    return null;
  }

  function findBestMove(board, side, positionCounts, plyCount, lastMove, budgetMs) {
    var moves = generateMoves(board, side);
    if (moves.length === 0) return null;
    if (moves.length === 1) return moves[0];

    var bookMove = chooseOpeningMove(moves, plyCount, lastMove);
    if (bookMove) return bookMove;

    clearTTForSearch();
    killerA.fill(-1);
    killerB.fill(-1);
    for (var hi = 0; hi < historyTable.length; hi++) {
      historyTable[hi] >>= 1;
    }

    var h0 = hashBoard(board, side);
    var repMap = Object.create(null);
    if (positionCounts) {
      var keys = Object.keys(positionCounts);
      for (var ki = 0; ki < keys.length; ki++) {
        repMap[keys[ki]] = positionCounts[keys[ki]];
      }
    }

    var rootBudget = typeof budgetMs === "number" ? budgetMs : AI_TIME_BUDGET_MS;
    var startTime = Date.now();
    searchDeadline = startTime + rootBudget;
    searchAborted = false;
    searchNodes = 0;

    orderMoves(moves, board, -1, 0);
    var bestMove = moves[0];
    var bestVal = -INF;

    for (var depth = 1; depth <= AI_MAX_DEPTH; depth++) {
      var iterBestMove = null;
      var iterBestVal = -INF;
      var alpha = -INF;
      var beta = INF;

      // Always complete at least depth 2 even if time is super tight.
      if (depth > 2 && Date.now() >= searchDeadline) break;

      for (var i = 0; i < moves.length; i++) {
        var mv = moves[i];
        var undo = makeMove(board, mv, h0.hi, h0.lo);
        var val;
        if (i === 0) {
          val = -negamax(board, -side, depth - 1, -beta, -alpha, undo.hi, undo.lo, 1, 0, repMap);
        } else {
          val = -negamax(board, -side, depth - 1, -alpha - 1, -alpha, undo.hi, undo.lo, 1, 0, repMap);
          if (val > alpha && !searchAborted) {
            val = -negamax(board, -side, depth - 1, -beta, -alpha, undo.hi, undo.lo, 1, 0, repMap);
          }
        }
        unmakeMove(board, mv, undo);

        if (searchAborted && depth > 2) break;

        if (val > iterBestVal) {
          iterBestVal = val;
          iterBestMove = mv;
        }
        if (val > alpha) alpha = val;
      }

      if (!searchAborted || depth <= 2) {
        if (iterBestMove) {
          bestMove = iterBestMove;
          bestVal = iterBestVal;
          // Bubble best move to front for next iteration.
          var bi = moves.indexOf(bestMove);
          if (bi > 0) {
            moves.splice(bi, 1);
            moves.unshift(bestMove);
          }
        }
        // Forced win or forced loss found within depth — stop early if decisive.
        if (Math.abs(bestVal) > WIN_SCORE - 100 && depth >= 4) break;
      } else {
        break;
      }
      if (Date.now() - startTime > rootBudget * 0.65) break;
    }

    return bestMove;
  }

  /* ---- If we're running in Node for automated verification, skip DOM ---- */
  if (typeof document === "undefined") return;

  /* ---- DOM refs ---- */
  var trayEl = document.getElementById("chk-tray");
  var boardEl = document.getElementById("chk-board");
  var boardWrapEl = document.getElementById("chk-board-wrap");
  var animLayerEl = document.getElementById("chk-anim-layer");
  var newGameBtn = document.getElementById("chk-new-game");
  var rulesBtn = document.getElementById("chk-rules-btn");
  var rulesModalEl = document.getElementById("chk-rules-modal");
  var rulesCloseBtn = document.getElementById("chk-rules-close");
  var rulesDoneBtn = document.getElementById("chk-rules-done");
  var playAgainBtn = document.getElementById("chk-play-again");
  var sideBlackBtn = document.getElementById("chk-side-black");
  var sideRedBtn = document.getElementById("chk-side-red");

  var turnStatEl = document.getElementById("chk-turn");
  var statHumanEl = document.getElementById("chk-stat-human");
  var statCpuEl = document.getElementById("chk-stat-cpu");
  var piecesHumanEl = document.getElementById("chk-pieces-human");
  var piecesCpuEl = document.getElementById("chk-pieces-cpu");
  var recordEl = document.getElementById("chk-record");

  var turnBadgeEl = document.getElementById("chk-turn-badge");
  var actionBadgeEl = document.getElementById("chk-action-badge");
  var hintEl = document.getElementById("chk-hint");
  var statusEl = document.getElementById("chk-status");
  var gameoverEl = document.getElementById("chk-gameover");
  var gameoverTitleEl = document.getElementById("chk-gameover-title");
  var gameoverDetailEl = document.getElementById("chk-gameover-detail");

  var moveCountEl = document.getElementById("chk-move-count");
  var capturedHumanEl = document.getElementById("chk-captured-human");
  var capturedCpuEl = document.getElementById("chk-captured-cpu");
  var capturedHumanCountEl = document.getElementById("chk-captured-human-count");
  var capturedCpuCountEl = document.getElementById("chk-captured-cpu-count");

  if (!boardEl || !newGameBtn || !sideBlackBtn || !sideRedBtn) {
    return;
  }

  /* ---- Persistence ---- */
  function freshStats() {
    return { wins: 0, losses: 0, draws: 0 };
  }

  function loadStats() {
    try {
      var raw = localStorage.getItem(STATS_KEY);
      if (!raw) return freshStats();
      var d = JSON.parse(raw);
      return {
        wins: Number.isInteger(d.wins) && d.wins >= 0 ? d.wins : 0,
        losses: Number.isInteger(d.losses) && d.losses >= 0 ? d.losses : 0,
        draws: Number.isInteger(d.draws) && d.draws >= 0 ? d.draws : 0
      };
    } catch (e) {
      return freshStats();
    }
  }

  function saveStats() {
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    } catch (e) {}
  }

  function freshState(humanSide) {
    var board = initialBoard();
    var h0 = hashBoard(board, SIDE_BLACK);
    var posCounts = {};
    posCounts[hashKeyString(h0.hi, h0.lo)] = 1;
    return {
      v: 1,
      humanSide: humanSide === "red" ? "red" : "black",
      board: Array.from(board),
      turn: SIDE_BLACK, // Black ALWAYS goes first.
      chainSq: null,
      quietPlies: 0,
      plyCount: 0,
      lastMove: null, // { from, to, caps }
      positionCounts: posCounts,
      status: "playing", // "playing" | "human_win" | "cpu_win" | "draw"
      endReason: "",
      message: humanSide === "red"
        ? "Black moves first. CPU is thinking\u2026"
        : "Black moves first. Pick a highlighted piece to move."
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STATE_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || d.v !== 1) return null;
      if (d.humanSide !== "black" && d.humanSide !== "red") return null;
      if (!Array.isArray(d.board) || d.board.length !== 64) return null;
      var validBoard = d.board.every(function (v) {
        return v === -2 || v === -1 || v === 0 || v === 1 || v === 2;
      });
      if (!validBoard) return null;
      if (d.turn !== SIDE_BLACK && d.turn !== SIDE_RED) return null;
      var chainSq = (Number.isInteger(d.chainSq) && d.chainSq >= 0 && d.chainSq < 64) ? d.chainSq : null;
      return {
        v: 1,
        humanSide: d.humanSide,
        board: d.board.slice(),
        turn: d.turn,
        chainSq: chainSq,
        quietPlies: Number.isInteger(d.quietPlies) && d.quietPlies >= 0 ? d.quietPlies : 0,
        plyCount: Number.isInteger(d.plyCount) && d.plyCount >= 0 ? d.plyCount : 0,
        lastMove: (d.lastMove && Number.isInteger(d.lastMove.from) && Number.isInteger(d.lastMove.to))
          ? d.lastMove
          : null,
        positionCounts: (d.positionCounts && typeof d.positionCounts === "object") ? d.positionCounts : {},
        status: (d.status === "human_win" || d.status === "cpu_win" || d.status === "draw") ? d.status : "playing",
        endReason: typeof d.endReason === "string" ? d.endReason : "",
        message: typeof d.message === "string" ? d.message : ""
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

  var stats = loadStats();
  var state = loadState() || freshState("black");
  var selectedSq = state.chainSq; // Restore locked chain piece on reload
  var isAnimating = false;
  var isThinking = false;
  var turnToken = 0;
  var cpuTimer = null;
  var resetArmedTimer = null;
  var sideConfirmTimer = null;
  var pendingSide = null;
  var hoveredDestSq = null;

  var squareEls = new Array(64); // Indexed by DISPLAY slot (dr * 8 + dc)

  var reducedMotionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function humanSign() {
    return sideSign(state.humanSide);
  }

  function cpuSign() {
    return -humanSign();
  }

  function boardTyped() {
    var arr = new Int8Array(64);
    for (var i = 0; i < 64; i++) arr[i] = state.board[i];
    return arr;
  }

  function isFlipped() {
    return state.humanSide === "black";
  }

  function displayToCanon(dr, dc) {
    if (isFlipped()) return (7 - dr) * 8 + (7 - dc);
    return dr * 8 + dc;
  }

  function canonToDisplay(sq) {
    var r = sq >> 3;
    var c = sq & 7;
    if (isFlipped()) return { dr: 7 - r, dc: 7 - c };
    return { dr: r, dc: c };
  }

  function crownSVG() {
    return (
      '<svg class="chk-crown" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path fill="currentColor" d="M3 18h18l-1.6-9.5-4.7 3.8L12 5l-2.7 7.3L4.6 8.5 3 18zm1 2.2h16v1.8H4v-1.8z"/>' +
      "</svg>"
    );
  }

  function pieceElement(p, extraClass) {
    var el = document.createElement("div");
    el.className = "chk-piece " + (p > 0 ? "is-black" : "is-red") + (extraClass ? " " + extraClass : "");
    if (isKing(p)) el.innerHTML = crownSVG();
    return el;
  }

  function clearTimers() {
    turnToken++;
    if (cpuTimer) {
      clearTimeout(cpuTimer);
      cpuTimer = null;
    }
    if (animLayerEl) animLayerEl.innerHTML = "";
    isAnimating = false;
    isThinking = false;
  }

  function disarmReset() {
    if (resetArmedTimer) {
      clearTimeout(resetArmedTimer);
      resetArmedTimer = null;
    }
    newGameBtn.classList.remove("is-confirm");
    newGameBtn.textContent = "New game";
  }

  function disarmSideConfirm() {
    if (sideConfirmTimer) {
      clearTimeout(sideConfirmTimer);
      sideConfirmTimer = null;
    }
    pendingSide = null;
    sideBlackBtn.classList.remove("is-confirm");
    sideRedBtn.classList.remove("is-confirm");
  }

  /* ---- Build 8x8 board grid once ---- */
  function buildBoard() {
    boardEl.innerHTML = "";
    for (var dr = 0; dr < 8; dr++) {
      for (var dc = 0; dc < 8; dc++) {
        var idx = dr * 8 + dc;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chk-square " + ((dr + dc) % 2 === 1 ? "is-dark" : "is-light");
        btn.setAttribute("role", "gridcell");
        btn.dataset.dr = String(dr);
        btn.dataset.dc = String(dc);
        (function (dispR, dispC) {
          btn.addEventListener("click", function () {
            handleSquareClick(displayToCanon(dispR, dispC));
          });
          btn.addEventListener("mouseenter", function () {
            handleSquareHover(displayToCanon(dispR, dispC));
          });
          btn.addEventListener("mouseleave", function () {
            if (hoveredDestSq !== null) {
              hoveredDestSq = null;
              renderBoardHighlightsOnly();
            }
          });
        })(dr, dc);
        boardEl.appendChild(btn);
        squareEls[idx] = btn;
      }
    }
  }

  function handleSquareHover(sq) {
    if (state.status !== "playing" || state.turn !== humanSign() || selectedSq === null || isAnimating || isThinking) {
      return;
    }
    var opts = getUiLegalOptions(boardTyped(), state.turn, state.chainSq);
    var moves = opts.movesBySq[selectedSq] || [];
    var found = null;
    for (var i = 0; i < moves.length; i++) {
      if (moves[i].to === sq && opts.mustJump) {
        found = sq;
        break;
      }
    }
    if (found !== hoveredDestSq) {
      hoveredDestSq = found;
      renderBoardHighlightsOnly();
    }
  }

  function renderBoardHighlightsOnly() {
    var board = boardTyped();
    var opts = (state.status === "playing" && state.turn === humanSign() && !isAnimating && !isThinking)
      ? getUiLegalOptions(board, state.turn, state.chainSq)
      : { mustJump: false, locked: false, movableSquares: [], movesBySq: {} };

    var jumpedPreviewSq = -1;
    if (selectedSq !== null && hoveredDestSq !== null) {
      var list = opts.movesBySq[selectedSq] || [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].to === hoveredDestSq && typeof list[i].over === "number") {
          jumpedPreviewSq = list[i].over;
          break;
        }
      }
    }

    for (var dr = 0; dr < 8; dr++) {
      for (var dc = 0; dc < 8; dc++) {
        var sq = displayToCanon(dr, dc);
        var el = squareEls[dr * 8 + dc];
        el.classList.toggle("is-jumped-preview", sq === jumpedPreviewSq);
      }
    }
  }

  /* ---- Record position hash & check terminal state ---- */
  function recordPosition() {
    var h = hashBoard(boardTyped(), state.turn);
    var k = hashKeyString(h.hi, h.lo);
    state.positionCounts[k] = (state.positionCounts[k] || 0) + 1;
    return state.positionCounts[k];
  }

  function finishGame(outcome, reason) {
    state.status = outcome;
    state.endReason = reason;
    state.chainSq = null;
    selectedSq = null;
    if (outcome === "human_win") {
      stats.wins++;
      state.message = "You win! " + reason;
    } else if (outcome === "cpu_win") {
      stats.losses++;
      state.message = "CPU wins. " + reason;
    } else {
      stats.draws++;
      state.message = "Draw. " + reason;
    }
    saveStats();
    saveState();
    render();
  }

  function checkEndCondition() {
    var board = boardTyped();
    var counts = countPieces(board);
    var hSign = humanSign();

    if (counts.black === 0) {
      finishGame(hSign === SIDE_RED ? "human_win" : "cpu_win", "All Black pieces were captured.");
      return true;
    }
    if (counts.red === 0) {
      finishGame(hSign === SIDE_BLACK ? "human_win" : "cpu_win", "All Red pieces were captured.");
      return true;
    }

    var nextMoves = generateMoves(board, state.turn);
    if (nextMoves.length === 0) {
      var winnerIsHuman = state.turn !== hSign;
      finishGame(
        winnerIsHuman ? "human_win" : "cpu_win",
        sideName(state.turn) + " has no legal moves left."
      );
      return true;
    }

    var h = hashBoard(board, state.turn);
    var k = hashKeyString(h.hi, h.lo);
    if ((state.positionCounts[k] || 0) >= 3) {
      finishGame("draw", "Threefold repetition.");
      return true;
    }

    if (state.quietPlies >= MAX_QUIET_PLIES) {
      finishGame("draw", "40 moves without a capture or pawn advance.");
      return true;
    }

    return false;
  }

  /* ---- Piece hop animation ---- */
  function animateHop(fromSq, toSq, pieceVal, duration, onDone) {
    if (prefersReducedMotion() || !animLayerEl || !boardWrapEl) {
      onDone();
      return;
    }
    var rect = boardWrapEl.getBoundingClientRect();
    var cellW = rect.width / 8;
    var cellH = rect.height / 8;
    if (cellW <= 0 || cellH <= 0) {
      onDone();
      return;
    }

    var pSize = cellW * 0.78;
    var offsetX = (cellW - pSize) / 2;
    var offsetY = (cellH - pSize) / 2;

    var fromD = canonToDisplay(fromSq);
    var toD = canonToDisplay(toSq);

    var startX = fromD.dc * cellW + offsetX;
    var startY = fromD.dr * cellH + offsetY;
    var endX = toD.dc * cellW + offsetX;
    var endY = toD.dr * cellH + offsetY;

    var flyer = pieceElement(pieceVal, "is-flying");
    flyer.style.width = pSize + "px";
    flyer.style.height = pSize + "px";
    flyer.style.transform = "translate3d(" + startX + "px, " + startY + "px, 0)";
    animLayerEl.appendChild(flyer);

    if (typeof flyer.animate !== "function") {
      flyer.remove();
      onDone();
      return;
    }

    var token = turnToken;
    var isJump = Math.abs((toSq >> 3) - (fromSq >> 3)) === 2;
    var midX = (startX + endX) / 2;
    var midY = (startY + endY) / 2 - (isJump ? cellH * 0.28 : cellH * 0.08);
    var midScale = isJump ? 1.12 : 1.04;

    var anim = flyer.animate(
      [
        { transform: "translate3d(" + startX + "px, " + startY + "px, 0) scale(1)", offset: 0 },
        { transform: "translate3d(" + midX + "px, " + midY + "px, 0) scale(" + midScale + ")", offset: 0.5 },
        { transform: "translate3d(" + endX + "px, " + endY + "px, 0) scale(1)", offset: 1 }
      ],
      {
        duration: duration,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards"
      }
    );

    anim.onfinish = function () {
      if (flyer.parentNode) flyer.remove();
      if (token !== turnToken) return;
      onDone();
    };
  }

  /* ---- Human interactions ---- */
  function handleSquareClick(sq) {
    if (state.status !== "playing" || state.turn !== humanSign() || isAnimating || isThinking) return;
    disarmReset();
    disarmSideConfirm();

    var board = boardTyped();
    var opts = getUiLegalOptions(board, state.turn, state.chainSq);

    // If a piece is already selected, check if clicked square is one of its legal targets.
    if (selectedSq !== null) {
      var candidateMoves = opts.movesBySq[selectedSq] || [];
      for (var i = 0; i < candidateMoves.length; i++) {
        if (candidateMoves[i].to === sq) {
          executeHumanStep(candidateMoves[i], opts.mustJump);
          return;
        }
      }
    }

    // Once a jump chain starts, the player CANNOT switch pieces or turn back.
    if (state.chainSq !== null) {
      state.message = "Finish your jump! Move the locked piece to a highlighted square.";
      render();
      return;
    }

    // Otherwise, clicking a legal movable piece selects (or deselects) it.
    if (opts.movesBySq[sq]) {
      selectedSq = (selectedSq === sq) ? null : sq;
      hoveredDestSq = null;
      if (selectedSq === null) {
        state.message = opts.mustJump
          ? "Jump available \u2014 pick a glowing piece to capture."
          : "Pick a highlighted piece to move.";
      } else {
        var count = opts.movesBySq[selectedSq].length;
        state.message = opts.mustJump
          ? (count > 1 ? "Choose which jump to take." : "Click the ringed square to jump.")
          : (count > 1 ? "Choose a highlighted square to move." : "Click the highlighted square to move.");
      }
      render();
      return;
    }

    // Clicked an illegal piece or empty square.
    if (opts.mustJump && board[sq] !== EMPTY && (board[sq] > 0 ? SIDE_BLACK : SIDE_RED) === humanSign()) {
      state.message = "Forced jump! You must move a piece that can capture.";
      render();
    } else if (selectedSq !== null) {
      selectedSq = null;
      hoveredDestSq = null;
      state.message = opts.mustJump
        ? "Jump available \u2014 pick a glowing piece to capture."
        : "Pick a highlighted piece to move.";
      render();
    }
  }

  function executeHumanStep(step, isJump) {
    var pieceVal = state.board[step.from];
    var wasMan = !isKing(pieceVal);

    isAnimating = true;
    hoveredDestSq = null;
    hideSquarePieceTemporarily(step.from);

    animateHop(step.from, step.to, pieceVal, HUMAN_HOP_DURATION, function () {
      isAnimating = false;

      // Apply single step to board.
      state.board[step.from] = EMPTY;
      if (isJump && typeof step.over === "number") {
        state.board[step.over] = EMPTY;
      }
      var promoted = wasMan && isPromoRow(humanSign(), step.to);
      state.board[step.to] = promoted ? (humanSign() === SIDE_BLACK ? BK : RK) : pieceVal;

      state.lastMove = {
        from: step.from,
        to: step.to,
        caps: isJump ? [step.over] : []
      };

      // If this was a jump and piece didn't just promote, check for mandatory chain jumps!
      if (isJump && !promoted) {
        var nextJumps = immediateJumpsFrom(boardTyped(), step.to);
        if (nextJumps.length > 0) {
          state.chainSq = step.to;
          selectedSq = step.to;
          state.message = nextJumps.length > 1
            ? "Double jump! Choose the next landing square."
            : "Keep jumping! Complete your capture chain.";
          saveState();
          render();
          return;
        }
      }

      // Turn is complete.
      state.chainSq = null;
      selectedSq = null;
      state.plyCount++;
      if (isJump || wasMan) {
        state.quietPlies = 0;
        state.positionCounts = {};
      } else {
        state.quietPlies++;
      }

      state.turn = cpuSign();
      recordPosition();

      if (checkEndCondition()) return;

      state.message = promoted
        ? "Crowned! CPU is thinking\u2026"
        : "CPU is thinking\u2026";
      saveState();
      render();
      scheduleCpuTurn();
    });
  }

  function hideSquarePieceTemporarily(sq) {
    var d = canonToDisplay(sq);
    var el = squareEls[d.dr * 8 + d.dc];
    if (!el) return;
    var p = el.querySelector(".chk-piece");
    if (p) p.classList.add("is-hidden-for-anim");
  }

  /* ---- CPU turn ---- */
  function scheduleCpuTurn() {
    if (state.status !== "playing" || state.turn !== cpuSign()) return;
    var token = turnToken;
    isThinking = true;
    render();

    cpuTimer = setTimeout(function () {
      cpuTimer = null;
      if (token !== turnToken || state.status !== "playing" || state.turn !== cpuSign()) return;

      var move = findBestMove(
        boardTyped(),
        cpuSign(),
        state.positionCounts,
        state.plyCount,
        state.lastMove,
        AI_TIME_BUDGET_MS
      );

      isThinking = false;
      if (!move) {
        checkEndCondition();
        return;
      }

      playCpuMoveSequence(move, 0);
    }, CPU_DELAY_BEFORE_MOVE);
  }

  function playCpuMoveSequence(move, hopIdx) {
    var token = turnToken;
    var fromSq = move.path[hopIdx];
    var toSq = move.path[hopIdx + 1];
    var pieceVal = state.board[fromSq];
    var isFinalHop = hopIdx === move.path.length - 2;

    isAnimating = true;
    hideSquarePieceTemporarily(fromSq);

    animateHop(fromSq, toSq, pieceVal, CPU_HOP_DURATION, function () {
      if (token !== turnToken) return;
      state.board[fromSq] = EMPTY;
      if (move.isJump && hopIdx < move.caps.length) {
        state.board[move.caps[hopIdx]] = EMPTY;
      }
      var nextVal = (isFinalHop && move.promotes)
        ? (cpuSign() === SIDE_BLACK ? BK : RK)
        : pieceVal;
      state.board[toSq] = nextVal;
      state.lastMove = { from: move.from, to: toSq, caps: move.caps.slice(0, hopIdx + 1) };

      if (!isFinalHop) {
        state.message = "CPU continues jumping\u2026";
        isAnimating = false;
        render();
        cpuTimer = setTimeout(function () {
          cpuTimer = null;
          if (token !== turnToken) return;
          playCpuMoveSequence(move, hopIdx + 1);
        }, CPU_HOP_PAUSE);
        return;
      }

      // CPU turn complete.
      isAnimating = false;
      state.plyCount++;
      if (move.isJump || move.isMan) {
        state.quietPlies = 0;
        state.positionCounts = {};
      } else {
        state.quietPlies++;
      }

      state.turn = humanSign();
      recordPosition();
      saveState();

      if (checkEndCondition()) return;

      var humanOpts = getUiLegalOptions(boardTyped(), humanSign(), null);
      if (move.isJump && move.caps.length > 1) {
        state.message = "CPU made a " + move.caps.length + "-piece jump! " +
          (humanOpts.mustJump ? "Your turn \u2014 forced jump." : "Your turn.");
      } else if (move.promotes) {
        state.message = "CPU got a King! " +
          (humanOpts.mustJump ? "Your turn \u2014 forced jump." : "Your turn.");
      } else if (humanOpts.mustJump) {
        state.message = "Jump available! Pick a glowing piece to capture.";
      } else {
        state.message = "Your turn \u2014 pick a highlighted piece to move.";
      }
      saveState();
      render();
    });
  }

  /* ---- Controls ---- */
  function startNewGame(side) {
    clearTimers();
    disarmReset();
    disarmSideConfirm();
    hoveredDestSq = null;
    state = freshState(side || state.humanSide);
    selectedSq = null;
    saveState();
    render();
    if (state.turn === cpuSign()) {
      scheduleCpuTurn();
    }
  }

  function handleNewGameClick() {
    var inProgress = state.status === "playing" && state.plyCount > 0;
    if (!inProgress) {
      startNewGame(state.humanSide);
      return;
    }
    if (newGameBtn.classList.contains("is-confirm")) {
      startNewGame(state.humanSide);
      return;
    }
    disarmSideConfirm();
    newGameBtn.classList.add("is-confirm");
    newGameBtn.textContent = "Tap to confirm";
    resetArmedTimer = setTimeout(disarmReset, 3500);
  }

  function handleSideClick(chosenSide) {
    if (chosenSide === state.humanSide) {
      disarmSideConfirm();
      return;
    }
    var inProgress = state.status === "playing" && (state.plyCount > 0 || state.chainSq !== null);
    if (!inProgress || pendingSide === chosenSide) {
      startNewGame(chosenSide);
      return;
    }
    disarmReset();
    disarmSideConfirm();
    pendingSide = chosenSide;
    var btn = chosenSide === "black" ? sideBlackBtn : sideRedBtn;
    btn.classList.add("is-confirm");
    state.message = "Tap " + (chosenSide === "black" ? "Black" : "Red") + " again to switch sides and restart.";
    render();
    sideConfirmTimer = setTimeout(function () {
      disarmSideConfirm();
      if (state.status === "playing") {
        var opts = getUiLegalOptions(boardTyped(), humanSign(), state.chainSq);
        state.message = opts.mustJump
          ? "Jump available \u2014 pick a glowing piece to capture."
          : "Your turn \u2014 pick a highlighted piece to move.";
        render();
      }
    }, 3500);
  }

  /* ---- Render ---- */
  function renderCaptured(container, countEl, capturedCount, colorClass) {
    if (countEl) countEl.textContent = String(capturedCount);
    if (!container) return;
    container.innerHTML = "";
    for (var i = 0; i < capturedCount; i++) {
      var pip = document.createElement("span");
      pip.className = "chk-mini-pip " + colorClass;
      container.appendChild(pip);
    }
  }

  function render() {
    var board = boardTyped();
    var counts = countPieces(board);
    var isOver = state.status !== "playing";
    var isHumanTurn = !isOver && state.turn === humanSign();
    var isCpuTurn = !isOver && state.turn === cpuSign();

    var humanPieces = state.humanSide === "black" ? counts.black : counts.red;
    var cpuPieces = state.humanSide === "black" ? counts.red : counts.black;
    var humanCaptured = 12 - cpuPieces;
    var cpuCaptured = 12 - humanPieces;

    if (turnStatEl) turnStatEl.textContent = isOver ? "Done" : sideName(state.turn);
    if (piecesHumanEl) piecesHumanEl.textContent = String(humanPieces);
    if (piecesCpuEl) piecesCpuEl.textContent = String(cpuPieces);
    if (recordEl) recordEl.textContent = stats.wins + "-" + stats.losses + "-" + stats.draws;

    if (statHumanEl) {
      statHumanEl.classList.toggle("is-black", state.humanSide === "black");
      statHumanEl.classList.toggle("is-red", state.humanSide === "red");
    }
    if (statCpuEl) {
      statCpuEl.classList.toggle("is-black", state.humanSide === "red");
      statCpuEl.classList.toggle("is-red", state.humanSide === "black");
    }

    sideBlackBtn.classList.toggle("is-active", state.humanSide === "black");
    sideBlackBtn.setAttribute("aria-checked", state.humanSide === "black" ? "true" : "false");
    sideRedBtn.classList.toggle("is-active", state.humanSide === "red");
    sideRedBtn.setAttribute("aria-checked", state.humanSide === "red" ? "true" : "false");

    if (trayEl) trayEl.classList.toggle("is-cpu-turn", isCpuTurn);

    var opts = isHumanTurn && !isAnimating && !isThinking
      ? getUiLegalOptions(board, state.turn, state.chainSq)
      : { mustJump: false, locked: false, movableSquares: [], movesBySq: {} };

    if (turnBadgeEl) {
      turnBadgeEl.textContent = isOver ? "Finished" : (isCpuTurn ? "CPU's turn" : "Your turn");
      turnBadgeEl.classList.toggle("is-cpu", isCpuTurn);
      turnBadgeEl.classList.toggle("is-human", !isCpuTurn);
    }
    if (actionBadgeEl) {
      actionBadgeEl.classList.toggle("is-must-jump", isHumanTurn && opts.mustJump);
      if (isOver) {
        actionBadgeEl.textContent = "Game over";
      } else if (isCpuTurn) {
        actionBadgeEl.textContent = isThinking ? "Thinking\u2026" : "Moving\u2026";
      } else if (state.chainSq !== null) {
        actionBadgeEl.textContent = "Finish jump";
      } else if (opts.mustJump) {
        actionBadgeEl.textContent = "Must jump!";
      } else if (state.plyCount === 0) {
        actionBadgeEl.textContent = "Black first";
      } else {
        actionBadgeEl.textContent = selectedSq !== null ? "Pick destination" : "Select a piece";
      }
    }
    if (hintEl) {
      if (isOver) hintEl.textContent = "Final position";
      else if (isCpuTurn) hintEl.textContent = "CPU is " + (state.humanSide === "black" ? "Red" : "Black");
      else if (state.chainSq !== null) hintEl.textContent = "Locked \u2014 keep jumping";
      else if (opts.mustJump) hintEl.textContent = "Jump required";
      else hintEl.textContent = selectedSq !== null ? "Tap a golden dot" : "Tap a glowing piece";
    }

    if (moveCountEl) {
      moveCountEl.textContent = "Move " + (Math.floor(state.plyCount / 2) + 1);
    }

    renderCaptured(
      capturedHumanEl,
      capturedHumanCountEl,
      humanCaptured,
      state.humanSide === "black" ? "is-red" : "is-black"
    );
    renderCaptured(
      capturedCpuEl,
      capturedCpuCountEl,
      cpuCaptured,
      state.humanSide === "black" ? "is-black" : "is-red"
    );

    if (statusEl) {
      statusEl.hidden = isOver;
      statusEl.textContent = state.message;
      statusEl.classList.toggle("is-alert", isHumanTurn && opts.mustJump);
    }

    if (gameoverEl) {
      gameoverEl.hidden = !isOver;
      if (isOver) {
        if (gameoverTitleEl) {
          if (state.status === "human_win") gameoverTitleEl.textContent = "You win!";
          else if (state.status === "cpu_win") gameoverTitleEl.textContent = "CPU wins";
          else gameoverTitleEl.textContent = "It\u2019s a draw!";
        }
        if (gameoverDetailEl) {
          gameoverDetailEl.textContent = state.endReason;
        }
      }
    }

    // Build lookup sets for fast square class updates.
    var destMap = {};
    var jumpedPreviewSq = -1;
    if (selectedSq !== null && opts.movesBySq[selectedSq]) {
      var mList = opts.movesBySq[selectedSq];
      for (var mi = 0; mi < mList.length; mi++) {
        destMap[mList[mi].to] = mList[mi];
        if (hoveredDestSq === mList[mi].to && typeof mList[mi].over === "number") {
          jumpedPreviewSq = mList[mi].over;
        }
      }
    }

    for (var dr = 0; dr < 8; dr++) {
      for (var dc = 0; dc < 8; dc++) {
        var sq = displayToCanon(dr, dc);
        var el = squareEls[dr * 8 + dc];
        var p = board[sq];
        var isDark = (dr + dc) % 2 === 1;
        var isMovable = Boolean(opts.movesBySq[sq]);
        var isSelected = (sq === selectedSq);
        var isLocked = (sq === state.chainSq);
        var destMove = destMap[sq] || null;
        var isDest = destMove !== null;

        el.className = "chk-square " + (isDark ? "is-dark" : "is-light");
        if (isMovable) el.classList.add("is-movable");
        if (isMovable && opts.mustJump) el.classList.add("is-forced-piece");
        if (isSelected) el.classList.add("is-selected");
        if (isLocked) el.classList.add("is-locked");
        if (isDest) {
          el.classList.add("is-dest");
          if (opts.mustJump) el.classList.add("is-jump-dest");
        }
        if (isMovable || isDest || isSelected) el.classList.add("is-interactive");
        if (sq === jumpedPreviewSq) el.classList.add("is-jumped-preview");

        var ariaLabel = "Row " + (8 - dr) + ", column " + String.fromCharCode(65 + dc);
        if (p !== EMPTY) {
          ariaLabel += ", " + (p > 0 ? "Black" : "Red") + (isKing(p) ? " king" : " piece");
          if (isLocked) ariaLabel += ", must continue jumping";
          else if (isSelected) ariaLabel += ", selected";
          else if (isMovable && opts.mustJump) ariaLabel += ", must jump";
          else if (isMovable) ariaLabel += ", movable";
        } else if (isDest) {
          ariaLabel += opts.mustJump ? ", jump landing square" : ", legal destination";
        }
        el.setAttribute("aria-label", ariaLabel);

        el.innerHTML = "";
        if (p !== EMPTY) {
          el.appendChild(pieceElement(p, ""));
        }
      }
    }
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

  /* ---- Wire events ---- */
  newGameBtn.addEventListener("click", handleNewGameClick);
  if (rulesBtn) rulesBtn.addEventListener("click", openRulesModal);
  if (rulesCloseBtn) rulesCloseBtn.addEventListener("click", closeRulesModal);
  if (rulesDoneBtn) rulesDoneBtn.addEventListener("click", closeRulesModal);
  if (rulesModalEl) {
    rulesModalEl.addEventListener("click", function (e) {
      if (e.target === rulesModalEl) closeRulesModal();
    });
  }
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeRulesModal();
  });
  if (playAgainBtn) playAgainBtn.addEventListener("click", function () { startNewGame(state.humanSide); });
  sideBlackBtn.addEventListener("click", function () { handleSideClick("black"); });
  sideRedBtn.addEventListener("click", function () { handleSideClick("red"); });

  buildBoard();
  render();

  // If the page loaded on CPU's turn (e.g., player chose Red or reloaded mid-turn), start CPU!
  if (state.status === "playing" && state.turn === cpuSign()) {
    scheduleCpuTurn();
  }
})();
