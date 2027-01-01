(function () {
  "use strict";

  var STATE_KEY = "arcade-four-across-state";
  var STATS_KEY = "arcade-four-across-stats";

  var COLS = 7;
  var ROWS = 6; // r = 0 (bottom) .. 5 (top) in engine coords; UI renders r = 5 at top .. 0 at bottom.
  var TOTAL_CELLS = COLS * ROWS;

  var EMPTY = 0;
  var RED = 1;    // Red always goes first
  var YELLOW = -1;

  // Bitboard split: bits 0..27 (cols 0..3) in lo, bits 28..48 (cols 4..6) in hi.
  // Each column occupies 7 bits: rows 0..5 + 1 zero sentinel bit at row 6.
  var MASK_LO = 0x0fffffff;
  var MASK_HI = 0x001fffff;
  var COL_ORDER = [3, 2, 4, 1, 5, 0, 6];

  var BOTTOM_LO = (1 << 0) | (1 << 7) | (1 << 14) | (1 << 21);
  var BOTTOM_HI = (1 << 0) | (1 << 7) | (1 << 14);
  var BOARD_MASK_LO = (0x3f << 0) | (0x3f << 7) | (0x3f << 14) | (0x3f << 21);
  var BOARD_MASK_HI = (0x3f << 0) | (0x3f << 7) | (0x3f << 14);

  // Precomputed per-column masks
  var COL_MASK_LO = new Int32Array(COLS);
  var COL_MASK_HI = new Int32Array(COLS);
  var COL_BOT_LO = new Int32Array(COLS);
  var COL_BOT_HI = new Int32Array(COLS);
  var COL_TOP_LO = new Int32Array(COLS);
  var COL_TOP_HI = new Int32Array(COLS);
  for (var ci = 0; ci < COLS; ci++) {
    if (ci < 4) {
      var sh = ci * 7;
      COL_BOT_LO[ci] = 1 << sh;
      COL_TOP_LO[ci] = 1 << (sh + 5);
      COL_MASK_LO[ci] = 0x3f << sh;
    } else {
      var shH = (ci - 4) * 7;
      COL_BOT_HI[ci] = 1 << shH;
      COL_TOP_HI[ci] = 1 << (shH + 5);
      COL_MASK_HI[ci] = 0x3f << shH;
    }
  }

  // Parity masks for threat evaluation:
  // Odd rows (1-indexed: 1, 3, 5 -> 0-indexed: 0, 2, 4) favor Red (first player).
  // Even rows (1-indexed: 2, 4, 6 -> 0-indexed: 1, 3, 5) favor Yellow (second player).
  var ODD_COL = 0x15;  // bits 0, 2, 4
  var EVEN_COL = 0x2a; // bits 1, 3, 5
  var ODD_LO = (ODD_COL << 0) | (ODD_COL << 7) | (ODD_COL << 14) | (ODD_COL << 21);
  var ODD_HI = (ODD_COL << 0) | (ODD_COL << 7) | (ODD_COL << 14);
  var EVEN_LO = (EVEN_COL << 0) | (EVEN_COL << 7) | (EVEN_COL << 14) | (EVEN_COL << 21);
  var EVEN_HI = (EVEN_COL << 0) | (EVEN_COL << 7) | (EVEN_COL << 14);

  // Column 3 (center) mask for quick positional bonus
  var CENTER_LO = COL_MASK_LO[3];
  var NEAR_CENTER_LO = COL_MASK_LO[2];
  var NEAR_CENTER_HI = COL_MASK_HI[4];

  var INF = 1000000;
  var WIN_SCORE = 500000;
  var AI_TIME_BUDGET_MS = 650;
  var AI_MAX_DEPTH = 18;
  var CPU_DELAY_MS = 260;

  /* ---- Transposition Table ---- */
  var TT_BITS = 18; // 262,144 entries
  var TT_SIZE = 1 << TT_BITS;
  var TT_MASK = TT_SIZE - 1;
  var TT_EXACT = 1;
  var TT_LOWER = 2;
  var TT_UPPER = 3;

  var ttKeyLo = new Int32Array(TT_SIZE);
  var ttKeyHi = new Int32Array(TT_SIZE);
  var ttScore = new Int32Array(TT_SIZE);
  var ttMove = new Int8Array(TT_SIZE);
  var ttDepth = new Int8Array(TT_SIZE);
  var ttFlag = new Uint8Array(TT_SIZE);
  var ttAge = new Uint8Array(TT_SIZE);
  var currentTTAge = 0;

  function clearTTAge() {
    currentTTAge = (currentTTAge + 1) & 255;
    if (currentTTAge === 0) {
      ttFlag.fill(0);
      ttAge.fill(0);
      currentTTAge = 1;
    }
  }

  /* ---- 49-bit helpers (28 bits lo + 21 bits hi) ---- */
  function popcount32(x) {
    x = x - ((x >>> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    x = (x + (x >>> 4)) & 0x0f0f0f0f;
    return (Math.imul(x, 0x01010101) >>> 24) & 63;
  }

  function add49Lo(aLo, bLo) {
    return (aLo + bLo) & MASK_LO;
  }

  function add49Hi(aLo, aHi, bLo, bHi) {
    var carry = (aLo + bLo) >>> 28;
    return (aHi + bHi + carry) & MASK_HI;
  }

  // Right-shift 49-bit value by k (1..27)
  function shrLo(lo, hi, k) {
    return ((lo >>> k) | (hi << (28 - k))) & MASK_LO;
  }
  function shrHi(hi, k) {
    return hi >>> k;
  }
  // Left-shift 49-bit value by k (1..27)
  function shlLo(lo, k) {
    return (lo << k) & MASK_LO;
  }
  function shlHi(lo, hi, k) {
    return ((hi << k) | (lo >>> (28 - k))) & MASK_HI;
  }

  // Unique 49-bit key: key = pos + mask (exact bijection with zero collisions).
  function posKeyLo(pLo, mLo) {
    return (pLo + mLo) & MASK_LO;
  }
  function posKeyHi(pLo, pHi, mLo, mHi) {
    return (pHi + mHi + ((pLo + mLo) >>> 28)) & MASK_HI;
  }

  function hasWon(pLo, pHi) {
    var mLo, mHi, tLo, tHi;

    // Horizontal (shift 7)
    mLo = pLo & shrLo(pLo, pHi, 7);
    mHi = pHi & shrHi(pHi, 7);
    tLo = mLo & shrLo(mLo, mHi, 14);
    tHi = mHi & shrHi(mHi, 14);
    if ((tLo | tHi) !== 0) return true;

    // Diagonal \ (shift 6)
    mLo = pLo & shrLo(pLo, pHi, 6);
    mHi = pHi & shrHi(pHi, 6);
    tLo = mLo & shrLo(mLo, mHi, 12);
    tHi = mHi & shrHi(mHi, 12);
    if ((tLo | tHi) !== 0) return true;

    // Diagonal / (shift 8)
    mLo = pLo & shrLo(pLo, pHi, 8);
    mHi = pHi & shrHi(pHi, 8);
    tLo = mLo & shrLo(mLo, mHi, 16);
    tHi = mHi & shrHi(mHi, 16);
    if ((tLo | tHi) !== 0) return true;

    // Vertical (shift 1)
    mLo = pLo & (pLo >>> 1);
    mHi = pHi & (pHi >>> 1);
    if (((mLo & (mLo >>> 2)) | (mHi & (mHi >>> 2))) !== 0) return true;

    return false;
  }

  // Returns bitboard of ALL empty cells where player p would complete 4 in a row.
  function computeWinning(pLo, pHi, mLo, mHi) {
    var rLo = 0, rHi = 0;

    // Vertical (3 stacked below)
    var v1Lo = pLo << 1, v1Hi = pHi << 1;
    var v2Lo = pLo << 2, v2Hi = pHi << 2;
    var v3Lo = pLo << 3, v3Hi = pHi << 3;
    rLo |= (v1Lo & v2Lo & v3Lo) & MASK_LO;
    rHi |= (v1Hi & v2Hi & v3Hi) & MASK_HI;

    var dirs = [7, 6, 8];
    for (var i = 0; i < 3; i++) {
      var d = dirs[i];
      var d2 = d * 2;
      var d3 = d * 3;
      var sR1Lo = shrLo(pLo, pHi, d), sR1Hi = shrHi(pHi, d);
      var sL1Lo = shlLo(pLo, d), sL1Hi = shlHi(pLo, pHi, d);
      var p2Lo = sL1Lo & shlLo(pLo, d2), p2Hi = sL1Hi & shlHi(pLo, pHi, d2);
      var q2Lo = sR1Lo & shrLo(pLo, pHi, d2), q2Hi = sR1Hi & shrHi(pHi, d2);

      // X X X .
      rLo |= p2Lo & shlLo(pLo, d3);
      rHi |= p2Hi & shlHi(pLo, pHi, d3);
      // X X . X
      rLo |= p2Lo & sR1Lo;
      rHi |= p2Hi & sR1Hi;
      // X . X X
      rLo |= q2Lo & sL1Lo;
      rHi |= q2Hi & sL1Hi;
      // . X X X
      rLo |= q2Lo & shrLo(pLo, pHi, d3);
      rHi |= q2Hi & shrHi(pHi, d3);
    }

    rLo &= (BOARD_MASK_LO ^ mLo);
    rHi &= (BOARD_MASK_HI ^ mHi);
    return { lo: rLo, hi: rHi };
  }

  // Convert 2D grid (grid[r*7 + c], r = 0 bottom .. 5 top) to bitboards for given turn.
  function gridToBitboard(grid, turn) {
    var pLo = 0, pHi = 0, mLo = 0, mHi = 0;
    for (var c = 0; c < COLS; c++) {
      for (var r = 0; r < ROWS; r++) {
        var v = grid[r * COLS + c];
        if (v === EMPTY) continue;
        if (c < 4) {
          var b = 1 << (c * 7 + r);
          mLo |= b;
          if (v === turn) pLo |= b;
        } else {
          var bH = 1 << ((c - 4) * 7 + r);
          mHi |= bH;
          if (v === turn) pHi |= bH;
        }
      }
    }
    return { pLo: pLo, pHi: pHi, mLo: mLo, mHi: mHi };
  }

  function findDropRow(grid, col) {
    if (col < 0 || col >= COLS) return -1;
    for (var r = 0; r < ROWS; r++) {
      if (grid[r * COLS + col] === EMPTY) return r;
    }
    return -1;
  }

  function checkGridWin(grid) {
    var dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        var p = grid[r * COLS + c];
        if (p === EMPTY) continue;
        for (var d = 0; d < 4; d++) {
          var dr = dirs[d][0];
          var dc = dirs[d][1];
          var r3 = r + dr * 3;
          var c3 = c + dc * 3;
          if (r3 < 0 || r3 >= ROWS || c3 < 0 || c3 >= COLS) continue;
          if (
            grid[(r + dr) * COLS + (c + dc)] === p &&
            grid[(r + dr * 2) * COLS + (c + dc * 2)] === p &&
            grid[r3 * COLS + c3] === p
          ) {
            return {
              winner: p,
              cells: [
                { r: r, c: c },
                { r: r + dr, c: c + dc },
                { r: r + dr * 2, c: c + dc * 2 },
                { r: r3, c: c3 }
              ]
            };
          }
        }
      }
    }
    return null;
  }

  /* ---- Strong Four Across Evaluation (called at leaf depth === 0) ---- */
  function evaluatePosition(pLo, pHi, mLo, mHi, turn) {
    var oLo = mLo ^ pLo;
    var oHi = mHi ^ pHi;

    var myWin = computeWinning(pLo, pHi, mLo, mHi);
    var opWin = computeWinning(oLo, oHi, mLo, mHi);

    // Possible immediate landing bits: (mask + bottom) & board_mask
    var possLo = add49Lo(mLo, BOTTOM_LO) & BOARD_MASK_LO;
    var possHi = add49Hi(mLo, mHi, BOTTOM_LO, BOTTOM_HI) & BOARD_MASK_HI;

    // If current player already has a winning drop right now, huge win!
    if (((myWin.lo & possLo) | (myWin.hi & possHi)) !== 0) {
      return WIN_SCORE - 2;
    }

    // Count opponent immediate playable threats (if >= 2, current player is losing!)
    var opImm = popcount32(opWin.lo & possLo) + popcount32(opWin.hi & possHi);
    if (opImm >= 2) {
      return -(WIN_SCORE - 3);
    }

    var score = 0;

    // Center & near-center disc control
    score += popcount32(pLo & CENTER_LO) * 7 - popcount32(oLo & CENTER_LO) * 7;
    score += (popcount32(pLo & NEAR_CENTER_LO) + popcount32(pHi & NEAR_CENTER_HI)) * 3;
    score -= (popcount32(oLo & NEAR_CENTER_LO) + popcount32(oHi & NEAR_CENTER_HI)) * 3;

    // Winning threat counts with Four Across parity weighting!
    // Red (1) controls odd 1-indexed rows (ODD_LO/ODD_HI).
    // Yellow (-1) controls even 1-indexed rows (EVEN_LO/EVEN_HI).
    var myOddLo = turn === RED ? ODD_LO : EVEN_LO;
    var myOddHi = turn === RED ? ODD_HI : EVEN_HI;
    var opOddLo = turn === RED ? EVEN_LO : ODD_LO;
    var opOddHi = turn === RED ? EVEN_HI : ODD_HI;

    var myFavorable = popcount32(myWin.lo & myOddLo) + popcount32(myWin.hi & myOddHi);
    var myOther = popcount32(myWin.lo & opOddLo) + popcount32(myWin.hi & opOddHi);
    var opFavorable = popcount32(opWin.lo & opOddLo) + popcount32(opWin.hi & opOddHi);
    var opOther = popcount32(opWin.lo & myOddLo) + popcount32(opWin.hi & myOddHi);

    score += myFavorable * 48 + myOther * 22;
    score -= opFavorable * 48 + opOther * 22;

    // Double-stacked threats (vertical consecutive threats in the same column = forced win!).
    var myStack = ((myWin.lo & (myWin.lo >>> 1)) | (myWin.hi & (myWin.hi >>> 1)));
    var opStack = ((opWin.lo & (opWin.lo >>> 1)) | (opWin.hi & (opWin.hi >>> 1)));
    if (myStack !== 0) score += 90;
    if (opStack !== 0) score -= 90;

    // Also evaluate 2-in-a-row potential (two discs + two empty squares) across all directions via bitboards.
    score += countPotential2(pLo, pHi, mLo, mHi) * 4;
    score -= countPotential2(oLo, oHi, mLo, mHi) * 4;

    return score;
  }

  function countPotential2(pLo, pHi, mLo, mHi) {
    var emptyLo = BOARD_MASK_LO ^ mLo;
    var emptyHi = BOARD_MASK_HI ^ mHi;
    var total = 0;

    // Check adjacent pairs with empty space around them (horizontal, /, \)
    var dirs = [7, 6, 8];
    for (var i = 0; i < 3; i++) {
      var d = dirs[i];
      var sL1Lo = shlLo(pLo, d), sL1Hi = shlHi(pLo, pHi, d);
      var sR1Lo = shrLo(pLo, pHi, d), sR1Hi = shrHi(pHi, d);
      var eL1Lo = shlLo(emptyLo, d), eL1Hi = shlHi(emptyLo, emptyHi, d);
      var eR1Lo = shrLo(emptyLo, emptyHi, d), eR1Hi = shrHi(emptyHi, d);

      // X X . .
      total += popcount32(pLo & sL1Lo & eR1Lo & shrLo(emptyLo, emptyHi, d * 2));
      total += popcount32(pHi & sL1Hi & eR1Hi & shrHi(emptyHi, d * 2));
      // . X X .
      total += popcount32(pLo & sR1Lo & eL1Lo & shrLo(emptyLo, emptyHi, d * 2));
      total += popcount32(pHi & sR1Hi & eL1Hi & shrHi(emptyHi, d * 2));
      // . . X X
      total += popcount32(pLo & sR1Lo & shlLo(emptyLo, d) & shlLo(emptyLo, d * 2));
      total += popcount32(pHi & sR1Hi & shlHi(emptyLo, emptyHi, d) & shlHi(emptyLo, emptyHi, d * 2));
    }
    return total;
  }

  /* ---- Alpha-Beta Negamax Search ---- */
  var searchDeadline = 0;
  var searchAborted = false;
  var searchNodes = 0;

  function makeMoveBit(mLo, mHi, col) {
    var bLo = add49Lo(mLo, COL_BOT_LO[col]);
    var bHi = add49Hi(mLo, mHi, COL_BOT_LO[col], COL_BOT_HI[col]);
    return {
      mLo: (mLo | bLo) & MASK_LO,
      mHi: (mHi | bHi) & MASK_HI,
      moveLo: (bLo ^ (mLo & bLo)) & COL_MASK_LO[col],
      moveHi: (bHi ^ (mHi & bHi)) & COL_MASK_HI[col]
    };
  }

  function negamax(pLo, pHi, mLo, mHi, turn, movesPlayed, depth, alpha, beta) {
    if ((++searchNodes & 4095) === 0 && Date.now() >= searchDeadline) {
      searchAborted = true;
      return 0;
    }

    if (movesPlayed >= TOTAL_CELLS) return 0; // Draw

    var possLo = add49Lo(mLo, BOTTOM_LO) & BOARD_MASK_LO;
    var possHi = add49Hi(mLo, mHi, BOTTOM_LO, BOTTOM_HI) & BOARD_MASK_HI;

    // 1. Check immediate win for current player (exact!).
    var myWin = computeWinning(pLo, pHi, mLo, mHi);
    var immWinLo = myWin.lo & possLo;
    var immWinHi = myWin.hi & possHi;
    if ((immWinLo | immWinHi) !== 0) {
      return WIN_SCORE - movesPlayed;
    }

    // 2. Check opponent's immediate threats — forced block / double-threat loss!
    var oLo = mLo ^ pLo;
    var oHi = mHi ^ pHi;
    var opWin = computeWinning(oLo, oHi, mLo, mHi);
    var forcedLo = opWin.lo & possLo;
    var forcedHi = opWin.hi & possHi;

    var legalMoves = [];
    var forcedCount = popcount32(forcedLo) + popcount32(forcedHi);
    if (forcedCount >= 2) {
      // Opponent has two immediate winning drops — guaranteed loss next move!
      return -(WIN_SCORE - (movesPlayed + 2));
    }

    // Build non-losing candidate moves (avoid dropping directly underneath an opponent's winning square).
    var nonLosingLo = possLo;
    var nonLosingHi = possHi;
    if (forcedCount === 1) {
      nonLosingLo = forcedLo;
      nonLosingHi = forcedHi;
    }

    var opBelowLo = shrLo(opWin.lo, opWin.hi, 1);
    var opBelowHi = shrHi(opWin.hi, 1);
    nonLosingLo &= ~opBelowLo;
    nonLosingHi &= ~opBelowHi;

    if ((nonLosingLo | nonLosingHi) === 0) {
      // Every legal move loses next turn (or we're forced into one).
      return -(WIN_SCORE - (movesPlayed + 2));
    }

    // 3. Leaf evaluation
    if (depth <= 0) {
      return evaluatePosition(pLo, pHi, mLo, mHi, turn);
    }

    // 4. Transposition table lookup
    var kLo = posKeyLo(pLo, mLo);
    var kHi = posKeyHi(pLo, pHi, mLo, mHi);
    var ttIdx = (kLo ^ (kHi * 2654435761)) & TT_MASK;
    var ttBestCol = -1;
    var alphaOrig = alpha;

    if (ttFlag[ttIdx] !== 0 && ttKeyLo[ttIdx] === kLo && ttKeyHi[ttIdx] === kHi) {
      ttBestCol = ttMove[ttIdx];
      if (ttDepth[ttIdx] >= depth) {
        var cached = ttScore[ttIdx];
        var fl = ttFlag[ttIdx];
        if (fl === TT_EXACT) return cached;
        if (fl === TT_LOWER && cached >= beta) return cached;
        if (fl === TT_UPPER && cached <= alpha) return cached;
      }
    }

    // 5. Generate & score legal moves
    for (var i = 0; i < 7; i++) {
      var col = COL_ORDER[i];
      var mbitLo = nonLosingLo & COL_MASK_LO[col];
      var mbitHi = nonLosingHi & COL_MASK_HI[col];
      if ((mbitLo | mbitHi) === 0) continue;

      var s = 0;
      if (col === ttBestCol) {
        s = 100000;
      } else {
        // Threat score: how many winning squares does playing here create?
        var nWin = computeWinning(pLo | mbitLo, pHi | mbitHi, mLo | mbitLo, mHi | mbitHi);
        s = (popcount32(nWin.lo) + popcount32(nWin.hi)) * 10 + (3 - Math.abs(col - 3));
      }
      legalMoves.push({ col: col, bitLo: mbitLo, bitHi: mbitHi, score: s });
    }

    if (legalMoves.length > 1) {
      legalMoves.sort(function (a, b) { return b.score - a.score; });
    }

    var bestScore = -INF;
    var bestCol = legalMoves[0].col;

    for (var j = 0; j < legalMoves.length; j++) {
      var mv = legalMoves[j];
      var nmLo = mLo | mv.bitLo;
      var nmHi = mHi | mv.bitHi;
      var npLo = oLo; // Next player's pieces = current opponent's pieces
      var npHi = oHi;

      var val;
      if (j === 0) {
        val = -negamax(npLo, npHi, nmLo, nmHi, -turn, movesPlayed + 1, depth - 1, -beta, -alpha);
      } else {
        // Principal Variation Search (zero-window scout then re-search on fail-high)
        val = -negamax(npLo, npHi, nmLo, nmHi, -turn, movesPlayed + 1, depth - 1, -alpha - 1, -alpha);
        if (val > alpha && val < beta && !searchAborted) {
          val = -negamax(npLo, npHi, nmLo, nmHi, -turn, movesPlayed + 1, depth - 1, -beta, -alpha);
        }
      }

      if (searchAborted) return 0;

      if (val > bestScore) {
        bestScore = val;
        bestCol = mv.col;
      }
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    }

    // Store in TT
    if (ttFlag[ttIdx] === 0 || ttAge[ttIdx] !== currentTTAge || depth >= ttDepth[ttIdx]) {
      ttKeyLo[ttIdx] = kLo;
      ttKeyHi[ttIdx] = kHi;
      ttScore[ttIdx] = bestScore;
      ttMove[ttIdx] = bestCol;
      ttDepth[ttIdx] = depth;
      ttAge[ttIdx] = currentTTAge;
      if (bestScore <= alphaOrig) ttFlag[ttIdx] = TT_UPPER;
      else if (bestScore >= beta) ttFlag[ttIdx] = TT_LOWER;
      else ttFlag[ttIdx] = TT_EXACT;
    }

    return bestScore;
  }

  function findBestColumn(grid, turn, movesPlayed, budgetMs) {
    // Center opening for Red (mathematically proven winning first move).
    if (movesPlayed === 0) return 3;
    // Strong reply if Red opens center.
    if (movesPlayed === 1 && grid[3] === RED) return 3;

    var legal = [];
    for (var i = 0; i < 7; i++) {
      var col = COL_ORDER[i];
      if (findDropRow(grid, col) !== -1) legal.push(col);
    }
    if (legal.length === 0) return -1;
    if (legal.length === 1) return legal[0];

    var bb = gridToBitboard(grid, turn);
    var possLo = add49Lo(bb.mLo, BOTTOM_LO) & BOARD_MASK_LO;
    var possHi = add49Hi(bb.mLo, bb.mHi, BOTTOM_LO, BOTTOM_HI) & BOARD_MASK_HI;

    // Immediate winning move?
    var myWin = computeWinning(bb.pLo, bb.pHi, bb.mLo, bb.mHi);
    for (var w = 0; w < legal.length; w++) {
      var wc = legal[w];
      if (((myWin.lo & possLo & COL_MASK_LO[wc]) | (myWin.hi & possHi & COL_MASK_HI[wc])) !== 0) {
        return wc;
      }
    }

    // Immediate forced block?
    var oLo = bb.mLo ^ bb.pLo;
    var oHi = bb.mHi ^ bb.pHi;
    var opWin = computeWinning(oLo, oHi, bb.mLo, bb.mHi);
    for (var b = 0; b < legal.length; b++) {
      var bc = legal[b];
      if (((opWin.lo & possLo & COL_MASK_LO[bc]) | (opWin.hi & possHi & COL_MASK_HI[bc])) !== 0) {
        return bc;
      }
    }

    clearTTAge();
    var rootBudget = typeof budgetMs === "number" ? budgetMs : AI_TIME_BUDGET_MS;
    var startTime = Date.now();
    searchDeadline = startTime + rootBudget;
    searchAborted = false;
    searchNodes = 0;

    var bestCol = legal[0];
    var bestVal = -INF;
    var maxRemaining = TOTAL_CELLS - movesPlayed;
    var maxDepth = Math.min(AI_MAX_DEPTH, maxRemaining);

    for (var depth = 1; depth <= maxDepth; depth++) {
      if (depth > 4 && Date.now() >= searchDeadline) break;

      var iterBestCol = legal[0];
      var iterBestVal = -INF;
      var alpha = -INF;
      var beta = INF;

      for (var li = 0; li < legal.length; li++) {
        var c = legal[li];
        var mvBitLo = possLo & COL_MASK_LO[c];
        var mvBitHi = possHi & COL_MASK_HI[c];
        var nmLo = bb.mLo | mvBitLo;
        var nmHi = bb.mHi | mvBitHi;

        var val;
        if (li === 0) {
          val = -negamax(oLo, oHi, nmLo, nmHi, -turn, movesPlayed + 1, depth - 1, -beta, -alpha);
        } else {
          val = -negamax(oLo, oHi, nmLo, nmHi, -turn, movesPlayed + 1, depth - 1, -alpha - 1, -alpha);
          if (val > alpha && !searchAborted) {
            val = -negamax(oLo, oHi, nmLo, nmHi, -turn, movesPlayed + 1, depth - 1, -beta, -alpha);
          }
        }

        if (searchAborted && depth > 4) break;

        if (val > iterBestVal) {
          iterBestVal = val;
          iterBestCol = c;
        }
        if (val > alpha) alpha = val;
      }

      if (!searchAborted || depth <= 4) {
        bestCol = iterBestCol;
        bestVal = iterBestVal;
        var idx = legal.indexOf(bestCol);
        if (idx > 0) {
          legal.splice(idx, 1);
          legal.unshift(bestCol);
        }
        if (Math.abs(bestVal) > WIN_SCORE - 100) break; // Found forced win or loss!
      } else {
        break;
      }
      if (Date.now() - startTime > rootBudget * 0.65) break;
    }

    return bestCol;
  }

  /* ---- Allow Node VM verification without DOM ---- */
  if (typeof document === "undefined") return;

  /* ---- DOM refs ---- */
  var boardEl = document.getElementById("fa-board");
  var boardWrapEl = document.getElementById("fa-board-wrap");
  var previewRowEl = document.getElementById("fa-preview-row");
  var animLayerEl = document.getElementById("fa-anim-layer");
  var newGameBtn = document.getElementById("fa-new-game");
  var rulesBtn = document.getElementById("fa-rules-btn");
  var rulesModalEl = document.getElementById("fa-rules-modal");
  var rulesCloseBtn = document.getElementById("fa-rules-close");
  var rulesDoneBtn = document.getElementById("fa-rules-done");
  var playAgainBtn = document.getElementById("fa-play-again");
  var sideRedBtn = document.getElementById("fa-side-red");
  var sideYellowBtn = document.getElementById("fa-side-yellow");

  var turnStatEl = document.getElementById("fa-turn");
  var statHumanEl = document.getElementById("fa-stat-human");
  var statCpuEl = document.getElementById("fa-stat-cpu");
  var discsHumanEl = document.getElementById("fa-discs-human");
  var discsCpuEl = document.getElementById("fa-discs-cpu");
  var recordEl = document.getElementById("fa-record");

  var turnBadgeEl = document.getElementById("fa-turn-badge");
  var hintEl = document.getElementById("fa-hint");
  var statusEl = document.getElementById("fa-status");
  var gameoverEl = document.getElementById("fa-gameover");
  var gameoverTitleEl = document.getElementById("fa-gameover-title");
  var gameoverDetailEl = document.getElementById("fa-gameover-detail");

  var moveCountEl = document.getElementById("fa-move-count");
  var discsLeftEl = document.getElementById("fa-discs-left");
  var youColorEl = document.getElementById("fa-you-color");
  var cpuColorEl = document.getElementById("fa-cpu-color");

  if (!boardEl || !newGameBtn || !sideRedBtn || !sideYellowBtn) {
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
    var hs = humanSide === "yellow" ? "yellow" : "red";
    return {
      v: 1,
      humanSide: hs,
      grid: new Array(TOTAL_CELLS).fill(EMPTY),
      turn: RED, // Red always goes first
      movesPlayed: 0,
      winCells: [],
      status: "playing", // "playing" | "human_win" | "cpu_win" | "draw"
      endReason: "",
      message: hs === "yellow"
        ? "Red moves first. CPU is thinking\u2026"
        : "Red moves first. Drop a disc in any column."
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STATE_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || d.v !== 1) return null;
      if (d.humanSide !== "red" && d.humanSide !== "yellow") return null;
      if (!Array.isArray(d.grid) || d.grid.length !== TOTAL_CELLS) return null;
      var valid = d.grid.every(function (v) { return v === -1 || v === 0 || v === 1; });
      if (!valid) return null;
      if (d.turn !== RED && d.turn !== YELLOW) return null;
      return {
        v: 1,
        humanSide: d.humanSide,
        grid: d.grid.slice(),
        turn: d.turn,
        movesPlayed: Number.isInteger(d.movesPlayed) && d.movesPlayed >= 0 ? d.movesPlayed : 0,
        winCells: Array.isArray(d.winCells) ? d.winCells : [],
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
  var state = loadState() || freshState("red");
  var hoverCol = -1;
  var isAnimating = false;
  var isThinking = false;
  var turnToken = 0;
  var cpuTimer = null;
  var resetArmedTimer = null;
  var sideConfirmTimer = null;
  var pendingSide = null;

  var cellEls = new Array(TOTAL_CELLS); // indexed by engine [r * 7 + c]
  var previewSlots = new Array(COLS);

  var reducedMotionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function humanSign() {
    return state.humanSide === "yellow" ? YELLOW : RED;
  }

  function cpuSign() {
    return -humanSign();
  }

  function colorName(sign) {
    return sign === RED ? "Red" : "Yellow";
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
    sideRedBtn.classList.remove("is-confirm");
    sideYellowBtn.classList.remove("is-confirm");
  }

  /* ---- Build preview row + 7x6 grid once ---- */
  function buildBoard() {
    if (previewRowEl) {
      previewRowEl.innerHTML = "";
      for (var pc = 0; pc < COLS; pc++) {
        var slot = document.createElement("div");
        slot.className = "fa-preview-slot";
        var disc = document.createElement("div");
        disc.className = "fa-preview-disc is-red";
        slot.appendChild(disc);
        previewRowEl.appendChild(slot);
        previewSlots[pc] = slot;
      }
    }

    boardEl.innerHTML = "";
    // Visual top row is r = 5, visual bottom row is r = 0.
    for (var vr = 0; vr < ROWS; vr++) {
      var r = ROWS - 1 - vr;
      for (var c = 0; c < COLS; c++) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fa-cell";
        btn.setAttribute("role", "gridcell");
        btn.dataset.r = String(r);
        btn.dataset.c = String(c);

        var hole = document.createElement("span");
        hole.className = "fa-hole";
        btn.appendChild(hole);

        (function (col) {
          btn.addEventListener("click", function () {
            handleColumnClick(col);
          });
          btn.addEventListener("mouseenter", function () {
            setHoverCol(col);
          });
        })(c);

        boardEl.appendChild(btn);
        cellEls[r * COLS + c] = btn;
      }
    }

    boardEl.addEventListener("mouseleave", function () {
      setHoverCol(-1);
    });
  }

  function setHoverCol(col) {
    if (col === hoverCol) return;
    hoverCol = col;
    updateColumnHighlights();
  }

  function updateColumnHighlights() {
    var canPlay = state.status === "playing" && state.turn === humanSign() && !isAnimating && !isThinking;
    var activeCol = (canPlay && hoverCol >= 0 && findDropRow(state.grid, hoverCol) !== -1) ? hoverCol : -1;
    var targetRow = activeCol !== -1 ? findDropRow(state.grid, activeCol) : -1;
    var discClass = state.humanSide === "yellow" ? "is-yellow" : "is-red";

    for (var c = 0; c < COLS; c++) {
      var slot = previewSlots[c];
      if (slot) {
        slot.classList.toggle("is-active", c === activeCol);
        var pDisc = slot.firstChild;
        if (pDisc) pDisc.className = "fa-preview-disc " + discClass;
      }
      for (var r = 0; r < ROWS; r++) {
        var cell = cellEls[r * COLS + c];
        if (!cell) continue;
        cell.classList.toggle("is-col-hover", c === activeCol);
        cell.classList.toggle("is-target-hole", c === activeCol && r === targetRow);
      }
    }
  }

  /* ---- Drop animation ---- */
  function animateDrop(col, targetRow, sign, onDone) {
    if (prefersReducedMotion() || !animLayerEl || !boardWrapEl) {
      onDone();
      return;
    }

    var rect = animLayerEl.getBoundingClientRect();
    var cellW = rect.width / COLS;
    var cellH = rect.height / ROWS;
    if (cellW <= 0 || cellH <= 0) {
      onDone();
      return;
    }

    var size = cellW * 0.8;
    var x = col * cellW + (cellW - size) / 2;
    var vr = ROWS - 1 - targetRow;
    var startY = -size;
    var endY = vr * cellH + (cellH - size) / 2;

    var flyer = document.createElement("div");
    flyer.className = "fa-disc is-flying " + (sign === RED ? "is-red" : "is-yellow");
    flyer.style.width = size + "px";
    flyer.style.height = size + "px";
    flyer.style.transform = "translate3d(" + x + "px, " + startY + "px, 0)";
    animLayerEl.appendChild(flyer);

    if (typeof flyer.animate !== "function") {
      flyer.remove();
      onDone();
      return;
    }

    var token = turnToken;
    var distanceRows = vr + 1;
    var duration = 180 + distanceRows * 38;

    var anim = flyer.animate(
      [
        { transform: "translate3d(" + x + "px, " + startY + "px, 0)", offset: 0, easing: "cubic-bezier(0.32, 0, 0.72, 0.15)" },
        { transform: "translate3d(" + x + "px, " + endY + "px, 0)", offset: 0.82, easing: "ease-out" },
        { transform: "translate3d(" + x + "px, " + (endY - Math.min(10, cellH * 0.14)) + "px, 0)", offset: 0.92, easing: "ease-in" },
        { transform: "translate3d(" + x + "px, " + endY + "px, 0)", offset: 1 }
      ],
      { duration: duration, fill: "forwards" }
    );

    anim.onfinish = function () {
      if (flyer.parentNode) flyer.remove();
      if (token !== turnToken) return;
      onDone();
    };
  }

  /* ---- Move application ---- */
  function finishGame(outcome, reason, winCells) {
    state.status = outcome;
    state.endReason = reason;
    state.winCells = winCells || [];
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

  function applyDrop(col, sign) {
    var row = findDropRow(state.grid, col);
    if (row === -1) return;

    isAnimating = true;
    hoverCol = -1;
    updateColumnHighlights();

    animateDrop(col, row, sign, function () {
      isAnimating = false;
      state.grid[row * COLS + col] = sign;
      state.movesPlayed++;

      var win = checkGridWin(state.grid);
      if (win) {
        var isHumanWin = win.winner === humanSign();
        finishGame(
          isHumanWin ? "human_win" : "cpu_win",
          colorName(win.winner) + " lined up four in a row!",
          win.cells
        );
        return;
      }

      if (state.movesPlayed >= TOTAL_CELLS) {
        finishGame("draw", "The board is completely full.", []);
        return;
      }

      state.turn = -sign;
      if (state.turn === cpuSign()) {
        state.message = "CPU is thinking\u2026";
        saveState();
        render();
        scheduleCpuTurn();
      } else {
        state.message = "Your turn \u2014 drop a disc in any open column.";
        saveState();
        render();
      }
    });
  }

  function handleColumnClick(col) {
    if (state.status !== "playing" || state.turn !== humanSign() || isAnimating || isThinking) return;
    disarmReset();
    disarmSideConfirm();
    if (findDropRow(state.grid, col) === -1) {
      state.message = "Column " + (col + 1) + " is full. Pick another column.";
      render();
      return;
    }
    applyDrop(col, humanSign());
  }

  function scheduleCpuTurn() {
    if (state.status !== "playing" || state.turn !== cpuSign()) return;
    var token = turnToken;
    isThinking = true;
    render();

    cpuTimer = setTimeout(function () {
      cpuTimer = null;
      if (token !== turnToken || state.status !== "playing" || state.turn !== cpuSign()) return;

      var col = findBestColumn(state.grid, cpuSign(), state.movesPlayed, AI_TIME_BUDGET_MS);
      isThinking = false;
      if (col === -1) return;
      applyDrop(col, cpuSign());
    }, CPU_DELAY_MS);
  }

  /* ---- Controls ---- */
  function startNewGame(side) {
    clearTimers();
    disarmReset();
    disarmSideConfirm();
    hoverCol = -1;
    state = freshState(side || state.humanSide);
    saveState();
    render();
    if (state.turn === cpuSign()) {
      scheduleCpuTurn();
    }
  }

  function handleNewGameClick() {
    var inProgress = state.status === "playing" && state.movesPlayed > 0;
    if (!inProgress || newGameBtn.classList.contains("is-confirm")) {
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
    var inProgress = state.status === "playing" && state.movesPlayed > 0;
    if (!inProgress || pendingSide === chosenSide) {
      startNewGame(chosenSide);
      return;
    }
    disarmReset();
    disarmSideConfirm();
    pendingSide = chosenSide;
    var btn = chosenSide === "red" ? sideRedBtn : sideYellowBtn;
    btn.classList.add("is-confirm");
    state.message = "Tap " + (chosenSide === "red" ? "Red" : "Yellow") + " again to switch sides and restart.";
    render();
    sideConfirmTimer = setTimeout(function () {
      disarmSideConfirm();
      if (state.status === "playing") {
        state.message = "Your turn \u2014 drop a disc in any open column.";
        render();
      }
    }, 3500);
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
  function render() {
    var isOver = state.status !== "playing";
    var isHumanTurn = !isOver && state.turn === humanSign();
    var isCpuTurn = !isOver && state.turn === cpuSign();

    var redCount = 0;
    var yellowCount = 0;
    for (var i = 0; i < TOTAL_CELLS; i++) {
      if (state.grid[i] === RED) redCount++;
      else if (state.grid[i] === YELLOW) yellowCount++;
    }
    var humanDiscs = state.humanSide === "red" ? redCount : yellowCount;
    var cpuDiscs = state.humanSide === "red" ? yellowCount : redCount;

    if (turnStatEl) turnStatEl.textContent = isOver ? "Done" : colorName(state.turn);
    if (discsHumanEl) discsHumanEl.textContent = String(humanDiscs);
    if (discsCpuEl) discsCpuEl.textContent = String(cpuDiscs);
    if (recordEl) recordEl.textContent = stats.wins + "-" + stats.losses + "-" + stats.draws;

    if (statHumanEl) {
      statHumanEl.classList.toggle("is-red", state.humanSide === "red");
      statHumanEl.classList.toggle("is-yellow", state.humanSide === "yellow");
    }
    if (statCpuEl) {
      statCpuEl.classList.toggle("is-red", state.humanSide === "yellow");
      statCpuEl.classList.toggle("is-yellow", state.humanSide === "red");
    }

    sideRedBtn.classList.toggle("is-active", state.humanSide === "red");
    sideRedBtn.setAttribute("aria-checked", state.humanSide === "red" ? "true" : "false");
    sideYellowBtn.classList.toggle("is-active", state.humanSide === "yellow");
    sideYellowBtn.setAttribute("aria-checked", state.humanSide === "yellow" ? "true" : "false");

    if (turnBadgeEl) {
      turnBadgeEl.textContent = isOver ? "Finished" : (isCpuTurn ? "CPU's turn" : "Your turn");
      turnBadgeEl.classList.toggle("is-cpu", isCpuTurn);
      turnBadgeEl.classList.toggle("is-human", !isCpuTurn);
    }
    if (hintEl) {
      if (isOver) hintEl.textContent = "Final board";
      else if (isCpuTurn) hintEl.textContent = isThinking ? "Thinking\u2026" : "Dropping\u2026";
      else hintEl.textContent = "Tap a column to drop";
    }

    if (moveCountEl) moveCountEl.textContent = "Move " + (Math.floor(state.movesPlayed / 2) + 1);
    if (discsLeftEl) discsLeftEl.textContent = String(TOTAL_CELLS - state.movesPlayed);
    if (youColorEl) youColorEl.textContent = state.humanSide === "red" ? "Red" : "Yellow";
    if (cpuColorEl) cpuColorEl.textContent = state.humanSide === "red" ? "Yellow" : "Red";

    if (statusEl) {
      statusEl.hidden = isOver;
      statusEl.textContent = state.message;
    }

    if (gameoverEl) {
      gameoverEl.hidden = !isOver;
      if (isOver) {
        if (gameoverTitleEl) {
          if (state.status === "human_win") gameoverTitleEl.textContent = "You win!";
          else if (state.status === "cpu_win") gameoverTitleEl.textContent = "CPU wins";
          else gameoverTitleEl.textContent = "It\u2019s a draw!";
        }
        if (gameoverDetailEl) gameoverDetailEl.textContent = state.endReason;
      }
    }

    var winMap = {};
    for (var wi = 0; wi < state.winCells.length; wi++) {
      var wc = state.winCells[wi];
      winMap[wc.r * COLS + wc.c] = true;
    }

    var canPlay = isHumanTurn && !isAnimating && !isThinking;
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        var idx = r * COLS + c;
        var val = state.grid[idx];
        var btn = cellEls[idx];
        var hole = btn.firstChild;
        var openCol = findDropRow(state.grid, c) !== -1;

        btn.classList.toggle("is-interactive", canPlay && openCol);
        btn.setAttribute(
          "aria-label",
          "Column " + (c + 1) + ", row " + (r + 1) +
            (val === RED ? ", Red disc" : (val === YELLOW ? ", Yellow disc" : ", empty"))
        );

        hole.innerHTML = "";
        if (val !== EMPTY) {
          var disc = document.createElement("div");
          disc.className = "fa-disc " + (val === RED ? "is-red" : "is-yellow") + (winMap[idx] ? " is-win" : "");
          hole.appendChild(disc);
        }
      }
    }

    updateColumnHighlights();
  }

  /* ---- Events ---- */
  newGameBtn.addEventListener("click", handleNewGameClick);
  if (playAgainBtn) playAgainBtn.addEventListener("click", function () { startNewGame(state.humanSide); });
  sideRedBtn.addEventListener("click", function () { handleSideClick("red"); });
  sideYellowBtn.addEventListener("click", function () { handleSideClick("yellow"); });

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
    if (e.key >= "1" && e.key <= "7") {
      handleColumnClick(parseInt(e.key, 10) - 1);
    }
  });

  buildBoard();
  render();

  // If loaded on CPU's turn (e.g. player chose Yellow or reloaded mid-turn), trigger CPU move.
  if (state.status === "playing" && state.turn === cpuSign()) {
    scheduleCpuTurn();
  }
})();
