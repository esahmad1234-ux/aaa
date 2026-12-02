(function () {
  "use strict";

  const PIECES = {
    K: { w: "♔", b: "♚" },
    Q: { w: "♕", b: "♛" },
    R: { w: "♖", b: "♜" },
    B: { w: "♗", b: "♝" },
    N: { w: "♘", b: "♞" },
    P: { w: "♙", b: "♟" },
  };

  // centipawns (100 = one pawn)
  const PIECE_VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };

  let board = [];
  let turn = "w";
  let selected = null;
  let validMoves = [];
  let mode = "friend";
  let kingMoved = { w: false, b: false };
  let rookMoved = { w: [false, false], b: [false, false] };
  let lastMove = null;
  let lastMoveFrom = null;
  let pendingPromotion = null;
  let gameOver = false;
  let aiTimer = null;
  let aiLevel = "medium"; // "easy" | "medium" | "hard"
  let halfmoveClock = 0; // half-moves since the last pawn move or capture (fifty-move rule)
  let positionHistory = []; // one key per position reached in the current game (threefold repetition)

  function cancelAi() {
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  const boardEl = document.getElementById("board");
  const modeScreen = document.getElementById("modeScreen");
  const gameScreen = document.getElementById("gameScreen");
  const turnLabel = document.getElementById("turnLabel");
  const modeBadge = document.getElementById("modeBadge");
  const promotionOverlay = document.getElementById("promotionOverlay");
  const promotionPiecesEl = document.getElementById("promotionPieces");
  const gameOverOverlay = document.getElementById("gameOverOverlay");
  const gameOverTitle = document.getElementById("gameOverTitle");
  const gameOverMessage = document.getElementById("gameOverMessage");
  const modePrompt = document.getElementById("modePrompt");
  const modeButtonsEl = document.getElementById("modeButtons");
  const difficultyPicker = document.getElementById("difficultyPicker");

  // back to the first step of the mode screen (Vs Friend / Vs AI), hiding the difficulty picker
  function resetModeScreen() {
    difficultyPicker.classList.add("hidden");
    modePrompt.classList.remove("hidden");
    modeButtonsEl.classList.remove("hidden");
  }

  function initBoard() {
    board = [
      [
        { type: "R", color: "b" },
        { type: "N", color: "b" },
        { type: "B", color: "b" },
        { type: "Q", color: "b" },
        { type: "K", color: "b" },
        { type: "B", color: "b" },
        { type: "N", color: "b" },
        { type: "R", color: "b" },
      ],
      Array(8)
        .fill(null)
        .map(() => ({ type: "P", color: "b" })),
      ...Array(4)
        .fill(null)
        .map(() => Array(8).fill(null)),
      Array(8)
        .fill(null)
        .map(() => ({ type: "P", color: "w" })),
      [
        { type: "R", color: "w" },
        { type: "N", color: "w" },
        { type: "B", color: "w" },
        { type: "Q", color: "w" },
        { type: "K", color: "w" },
        { type: "B", color: "w" },
        { type: "N", color: "w" },
        { type: "R", color: "w" },
      ],
    ];
    turn = "w";
    selected = null;
    validMoves = [];
    kingMoved = { w: false, b: false };
    rookMoved = { w: [false, false], b: [false, false] };
    lastMove = null;
    lastMoveFrom = null;
    pendingPromotion = null;
    gameOver = false;
    halfmoveClock = 0;
    positionHistory = [positionKey()];
    cancelAi(); // a stale AI reply must never land on a fresh board
    promotionOverlay.classList.add("hidden");
  }

  function inBounds(r, c) {
    return r >= 0 && r < 8 && c >= 0 && c < 8;
  }

  function getPiece(r, c) {
    return inBounds(r, c) ? board[r][c] : null;
  }

  const STEP_DIRS = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [-1, 1], [1, -1], [1, 1],
  ];
  const KNIGHT_STEPS = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];

  // Is square (r, c) attacked by any piece of colour byColor?
  // Looks outwards from the square instead of generating every enemy move (much faster).
  function isSquareAttacked(r, c, byColor) {
    // pawns: a white pawn attacks upwards, so it sits one row *below* the target square
    const pr = byColor === "w" ? r + 1 : r - 1;
    for (const dc of [-1, 1]) {
      const p = getPiece(pr, c + dc);
      if (p && p.color === byColor && p.type === "P") return true;
    }
    for (const [dr, dc] of KNIGHT_STEPS) {
      const p = getPiece(r + dr, c + dc);
      if (p && p.color === byColor && p.type === "N") return true;
    }
    for (let i = 0; i < 8; i++) {
      const [dr, dc] = STEP_DIRS[i];
      const diagonal = i >= 4;
      const adj = getPiece(r + dr, c + dc);
      if (adj && adj.color === byColor && adj.type === "K") return true;
      let rr = r + dr;
      let cc = c + dc;
      while (inBounds(rr, cc)) {
        const p = board[rr][cc];
        if (p) {
          if (p.color === byColor && (p.type === "Q" || p.type === (diagonal ? "B" : "R"))) return true;
          break;
        }
        rr += dr;
        cc += dc;
      }
    }
    return false;
  }

  function getKingPos(color) {
    for (let r = 0; r < 8; r++)
      for (let c = 0; c < 8; c++) {
        const p = getPiece(r, c);
        if (p && p.type === "K" && p.color === color) return [r, c];
      }
    return null;
  }

  function getRawMoves(r, c, forAttackOnly) {
    const piece = getPiece(r, c);
    if (!piece) return [];
    const { type, color } = piece;
    const moves = [];
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
    const knightDirs = [
      [-2, -1],
      [-2, 1],
      [-1, -2],
      [-1, 2],
      [1, -2],
      [1, 2],
      [2, -1],
      [2, 1],
    ];

    function add(r1, c1) {
      if (!inBounds(r1, c1)) return;
      const target = getPiece(r1, c1);
      if (!target) moves.push([r1, c1]);
      else if (target.color !== color) moves.push([r1, c1]);
    }

    function slide(dr, dc) {
      let r1 = r + dr,
        c1 = c + dc;
      while (inBounds(r1, c1)) {
        const target = getPiece(r1, c1);
        if (!target) {
          moves.push([r1, c1]);
          r1 += dr;
          c1 += dc;
          continue;
        }
        if (target.color !== color) moves.push([r1, c1]);
        break;
      }
    }

    if (type === "R") {
      slide(-1, 0);
      slide(1, 0);
      slide(0, -1);
      slide(0, 1);
    } else if (type === "B") {
      slide(-1, -1);
      slide(-1, 1);
      slide(1, -1);
      slide(1, 1);
    } else if (type === "Q") {
      dirs.forEach(([dr, dc]) => slide(dr, dc));
    } else if (type === "N") {
      knightDirs.forEach(([dr, dc]) => add(r + dr, c + dc));
    } else if (type === "K") {
      dirs.forEach(([dr, dc]) => add(r + dr, c + dc));
      if (!forAttackOnly) {
        const homeR = color === "w" ? 7 : 0;
        const enemy = color === "w" ? "b" : "w";
        if (r === homeR && c === 4 && !kingMoved[color]) {
          const hasRook = (col) => {
            const p = getPiece(homeR, col);
            return !!p && p.type === "R" && p.color === color;
          };
          const safe = (...cols) => cols.every((col) => !isSquareAttacked(homeR, col, enemy));
          if (!rookMoved[color][0] && hasRook(0) && !getPiece(homeR, 1) && !getPiece(homeR, 2) && !getPiece(homeR, 3) && safe(4, 3, 2))
            moves.push([homeR, 2]);
          if (!rookMoved[color][1] && hasRook(7) && !getPiece(homeR, 5) && !getPiece(homeR, 6) && safe(4, 5, 6))
            moves.push([homeR, 6]);
        }
      }
    } else if (type === "P") {
      const forward = color === "w" ? -1 : 1;
      const startRow = color === "w" ? 6 : 1;
      if (!forAttackOnly) {
        if (!getPiece(r + forward, c)) {
          moves.push([r + forward, c]);
          if (r === startRow && !getPiece(r + 2 * forward, c)) moves.push([r + 2 * forward, c]);
        }
      }
      [[r + forward, c - 1], [r + forward, c + 1]].forEach(([r1, c1]) => {
        if (!inBounds(r1, c1)) return;
        const target = getPiece(r1, c1);
        // a pawn attacks both diagonals even when they are empty (matters for king safety / castling)
        if (forAttackOnly) {
          moves.push([r1, c1]);
          return;
        }
        if (target) {
          if (target.color !== color) moves.push([r1, c1]);
        } else if (lastMove && lastMove.piece === "P" && lastMove.fromC === lastMove.toC && lastMove.toR === r && lastMove.fromR === r + 2 * forward && lastMove.toC === c1) {
          moves.push([r1, c1]); // en passant
        }
      });
    }

    return moves;
  }

  function getLegalMoves(r, c) {
    const piece = getPiece(r, c);
    if (!piece || piece.color !== turn) return [];
    const raw = getRawMoves(r, c, false);
    const legal = [];
    const kr = piece.type === "K" ? r : getKingPos(turn)[0];
    const kc = piece.type === "K" ? c : getKingPos(turn)[1];

    for (const [toR, toC] of raw) {
      const captured = board[toR][toC];
      const fromPiece = board[r][c];
      board[toR][toC] = fromPiece;
      board[r][c] = null;

      let epRestore = null;
      if (piece.type === "P" && toC !== c && !captured) {
        // diagonal pawn move onto an empty square = en passant; the victim sits beside the pawn
        epRestore = [r, toC];
        board[r][toC] = null;
      }

      let castlingRook = null;
      if (piece.type === "K" && Math.abs(toC - c) === 2) {
        const rookCol = toC === 2 ? 0 : 7;
        const newRookCol = toC === 2 ? 3 : 5;
        castlingRook = { from: [r, rookCol], to: [r, newRookCol], piece: board[r][rookCol] };
        board[r][newRookCol] = board[r][rookCol];
        board[r][rookCol] = null;
      }

      const kingR = piece.type === "K" ? toR : kr;
      const kingC = piece.type === "K" ? toC : kc;
      const inCheck = isSquareAttacked(kingR, kingC, turn === "w" ? "b" : "w");

      board[r][c] = fromPiece;
      board[toR][toC] = captured;
      if (epRestore) board[epRestore[0]][epRestore[1]] = { type: "P", color: turn === "w" ? "b" : "w" };
      if (castlingRook) {
        board[castlingRook.from[0]][castlingRook.from[1]] = castlingRook.piece;
        board[castlingRook.to[0]][castlingRook.to[1]] = null;
      }

      if (!inCheck) legal.push([toR, toC]);
    }
    return legal;
  }

  function getAllMoves(color) {
    const moves = [];
    for (let r = 0; r < 8; r++)
      for (let c = 0; c < 8; c++) {
        const piece = getPiece(r, c);
        if (piece && piece.color === color) {
          getLegalMoves(r, c).forEach(([toR, toC]) => moves.push({ from: [r, c], to: [toR, toC] }));
        }
      }
    return moves;
  }

  function isCheck(color) {
    const k = getKingPos(color);
    return k && isSquareAttacked(k[0], k[1], color === "w" ? "b" : "w");
  }

  function isCheckmate(color) {
    return isCheck(color) && getAllMoves(color).length === 0;
  }

  function isStalemate(color) {
    return !isCheck(color) && getAllMoves(color).length === 0;
  }

  function makeMove(fromR, fromC, toR, toC, promotionType) {
    const piece = board[fromR][fromC];
    if (!piece) return false;
    const legal = getLegalMoves(fromR, fromC);
    if (!legal.some(([r, c]) => r === toR && c === toC)) return false;
    applyMove(fromR, fromC, toR, toC, promotionType);
    return true;
  }

  // Plays a move that is already known to be legal (the AI search uses this directly to skip re-validation).
  function applyMove(fromR, fromC, toR, toC, promotionType) {
    const piece = board[fromR][fromC];
    const captured = board[toR][toC];
    // fifty-move rule clock: any pawn move or capture resets it
    halfmoveClock = piece.type === "P" || captured ? 0 : halfmoveClock + 1;
    lastMoveFrom = [fromR, fromC];
    lastMove = { piece: piece.type, fromR, fromC, toR, toC };

    if (piece.type === "K") {
      if (piece.color === "w") kingMoved.w = true;
      else kingMoved.b = true;
      if (Math.abs(toC - fromC) === 2) {
        const rookCol = toC === 2 ? 0 : 7;
        const newRookCol = toC === 2 ? 3 : 5;
        board[fromR][newRookCol] = board[fromR][rookCol];
        board[fromR][rookCol] = null;
      }
    }
    // only a rook leaving its *home square* costs that side a castling right
    if (piece.type === "R" && fromR === (piece.color === "w" ? 7 : 0)) {
      if (fromC === 0) rookMoved[piece.color][0] = true;
      if (fromC === 7) rookMoved[piece.color][1] = true;
    }
    // a rook captured on its home square can no longer be castled with
    if (captured && captured.type === "R" && toR === (captured.color === "w" ? 7 : 0)) {
      if (toC === 0) rookMoved[captured.color][0] = true;
      if (toC === 7) rookMoved[captured.color][1] = true;
    }

    // en passant: a diagonal pawn move onto an empty square removes the pawn beside it
    if (piece.type === "P" && fromC !== toC && !captured) {
      board[fromR][toC] = null;
    }

    let promo = promotionType;
    if (piece.type === "P" && (toR === 0 || toR === 7)) promo = promo || "Q";
    board[toR][toC] = promo ? { type: promo, color: piece.color } : piece;
    board[fromR][fromC] = null;

    turn = turn === "w" ? "b" : "w";
  }

  // Piece objects are never mutated (moves just move/replace references), so rows can be copied shallowly.
  function copyBoard() {
    return board.map((row) => row.slice());
  }

  function copyFlags() {
    return {
      kingMoved: { ...kingMoved },
      rookMoved: { w: [...rookMoved.w], b: [...rookMoved.b] },
      halfmove: halfmoveClock,
      lastMoveFrom,
    };
  }

  function restoreBoard(b, flags, t, lm) {
    board = b.map((row) => row.slice());
    // copy, so moves explored later in the search can't corrupt the saved flags
    kingMoved = { ...flags.kingMoved };
    rookMoved = { w: [...flags.rookMoved.w], b: [...flags.rookMoved.b] };
    halfmoveClock = flags.halfmove;
    lastMoveFrom = flags.lastMoveFrom;
    turn = t;
    lastMove = lm;
  }

  /* =====================================================================
   *  DRAW RULES
   *  - insufficient material
   *  - fifty-move rule (100 half-moves without a pawn move or capture)
   *  - threefold repetition
   * ===================================================================== */

  // Squares colour: (r + c) % 2. Used for the "bishops on the same colour" case.
  function isInsufficientMaterial() {
    const minors = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p || p.type === "K") continue;
        if (p.type === "P" || p.type === "R" || p.type === "Q") return false; // can still mate
        minors.push({ type: p.type, shade: (r + c) % 2 });
      }
    }
    if (minors.length <= 1) return true; // K v K, K+B v K, K+N v K
    // only bishops, all on the same colour of square (also covers K+B v K+B)
    return minors.every((m) => m.type === "B" && m.shade === minors[0].shade);
  }

  function castlingKey() {
    let key = "";
    for (const color of ["w", "b"]) {
      const homeR = color === "w" ? 7 : 0;
      const king = getPiece(homeR, 4);
      if (!king || king.type !== "K" || king.color !== color || kingMoved[color]) continue;
      for (const side of [0, 1]) {
        const rook = getPiece(homeR, side === 0 ? 0 : 7);
        if (!rookMoved[color][side] && rook && rook.type === "R" && rook.color === color) key += color + side;
      }
    }
    return key || "-";
  }

  // The en passant square only counts for repetition if the capture is actually possible.
  function enPassantKey() {
    if (!lastMove || lastMove.piece !== "P" || Math.abs(lastMove.toR - lastMove.fromR) !== 2) return "-";
    const midR = (lastMove.fromR + lastMove.toR) / 2;
    for (const dc of [-1, 1]) {
      const c = lastMove.toC + dc;
      const p = getPiece(lastMove.toR, c);
      if (p && p.type === "P" && p.color === turn && getLegalMoves(lastMove.toR, c).some(([r, cc]) => r === midR && cc === lastMove.toC)) {
        return String(lastMove.toC);
      }
    }
    return "-";
  }

  // Two positions are "the same" if pieces, side to move, castling rights and en passant options all match.
  function positionKey() {
    let s = "";
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        s += p ? (p.color === "w" ? p.type : p.type.toLowerCase()) : ".";
      }
    }
    return s + turn + castlingKey() + enPassantKey();
  }

  function countOccurrences(key) {
    let n = 0;
    for (const k of positionHistory) if (k === key) n++;
    return n;
  }

  const DRAW_MESSAGES = {
    insufficient: "Neither side has enough material to checkmate.",
    fifty: "Fifty moves without a capture or a pawn move.",
    repetition: "The same position has occurred three times.",
  };

  function getDrawReason() {
    if (isInsufficientMaterial()) return "insufficient";
    if (halfmoveClock >= 100) return "fifty";
    if (countOccurrences(positionHistory[positionHistory.length - 1]) >= 3) return "repetition";
    return null;
  }

  /* =====================================================================
   *  AI
   *  evaluate() is positive when White is ahead, so White maximises and Black minimises.
   *  The search is iterative deepening + alpha-beta, with a time cap per move.
   * ===================================================================== */

  // Piece-square bonuses (centipawns) from White's point of view; row 0 = rank 8.
  const PST = {
    P: [
      0, 0, 0, 0, 0, 0, 0, 0,
      50, 50, 50, 50, 50, 50, 50, 50,
      10, 10, 20, 30, 30, 20, 10, 10,
      5, 5, 10, 25, 25, 10, 5, 5,
      0, 0, 0, 20, 20, 0, 0, 0,
      5, -5, -10, 0, 0, -10, -5, 5,
      5, 10, 10, -20, -20, 10, 10, 5,
      0, 0, 0, 0, 0, 0, 0, 0,
    ],
    N: [
      -50, -40, -30, -30, -30, -30, -40, -50,
      -40, -20, 0, 0, 0, 0, -20, -40,
      -30, 0, 10, 15, 15, 10, 0, -30,
      -30, 5, 15, 20, 20, 15, 5, -30,
      -30, 0, 15, 20, 20, 15, 0, -30,
      -30, 5, 10, 15, 15, 10, 5, -30,
      -40, -20, 0, 5, 5, 0, -20, -40,
      -50, -40, -30, -30, -30, -30, -40, -50,
    ],
    B: [
      -20, -10, -10, -10, -10, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 10, 10, 5, 0, -10,
      -10, 5, 5, 10, 10, 5, 5, -10,
      -10, 0, 10, 10, 10, 10, 0, -10,
      -10, 10, 10, 10, 10, 10, 10, -10,
      -10, 5, 0, 0, 0, 0, 5, -10,
      -20, -10, -10, -10, -10, -10, -10, -20,
    ],
    R: [
      0, 0, 0, 0, 0, 0, 0, 0,
      5, 10, 10, 10, 10, 10, 10, 5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      0, 0, 0, 5, 5, 0, 0, 0,
    ],
    Q: [
      -20, -10, -10, -5, -5, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 5, 5, 5, 0, -10,
      -5, 0, 5, 5, 5, 5, 0, -5,
      0, 0, 5, 5, 5, 5, 0, -5,
      -10, 5, 5, 5, 5, 5, 0, -10,
      -10, 0, 5, 0, 0, 0, 0, -10,
      -20, -10, -10, -5, -5, -10, -10, -20,
    ],
    K: [
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -20, -30, -30, -40, -40, -30, -30, -20,
      -10, -20, -20, -20, -20, -20, -20, -10,
      20, 20, 0, 0, 0, 0, 20, 20,
      20, 30, 10, 0, 0, 10, 30, 20,
    ],
  };

  const MATE = 100000;

  const LEVELS = {
    // looks only at its own next move, and 3 times in 10 just plays a random legal move
    easy: { label: "Easy", maxDepth: 1, timeMs: 0, randomChance: 0.3, quiesce: false, pst: false },
    // searches 3 plies, material only
    medium: { label: "Medium", maxDepth: 3, timeMs: 1500, randomChance: 0, quiesce: false, pst: false },
    // searches up to 6 plies (within ~2s), follows captures to the end, and values piece placement
    hard: { label: "Hard", maxDepth: 6, timeMs: 2000, randomChance: 0, quiesce: true, pst: true },
  };

  let cfg = LEVELS.medium; // settings of the search in progress
  let deadline = Infinity;
  let nodeCount = 0;
  const TIME_UP = { timeUp: true };

  function tick() {
    if ((++nodeCount & 255) === 0 && Date.now() > deadline) throw TIME_UP;
  }

  function evaluate() {
    let score = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p) continue;
        let v = PIECE_VALUES[p.type];
        if (cfg.pst) v += PST[p.type][p.color === "w" ? r * 8 + c : (7 - r) * 8 + c];
        score += p.color === "w" ? v : -v;
      }
    }
    return score;
  }

  // Legal moves, best-looking first (captures of valuable pieces by cheap ones, then promotions)
  function orderedMoves(color) {
    const moves = getAllMoves(color);
    for (const m of moves) {
      const victim = board[m.to[0]][m.to[1]];
      const mover = board[m.from[0]][m.from[1]];
      m.capture = !!victim;
      m.promo = mover.type === "P" && (m.to[0] === 0 || m.to[0] === 7);
      m.score = (victim ? 10 * PIECE_VALUES[victim.type] - PIECE_VALUES[mover.type] : 0) + (m.promo ? 800 : 0);
    }
    moves.sort((a, b) => b.score - a.score);
    return moves;
  }

  function snapshot() {
    return { b: copyBoard(), f: copyFlags(), t: turn, lm: lastMove };
  }

  function restoreSnapshot(s) {
    restoreBoard(s.b, s.f, s.t, s.lm);
  }

  // Only looks at captures/promotions so the search doesn't stop in the middle of an exchange.
  function quiesce(alpha, beta, isMax, qd) {
    tick();
    const stand = evaluate();
    if (qd === 0) return stand;
    if (isMax) {
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
    } else {
      if (stand <= alpha) return stand;
      if (stand < beta) beta = stand;
    }
    const moves = orderedMoves(isMax ? "w" : "b").filter((m) => m.capture || m.promo);
    if (moves.length === 0) return stand;
    const snap = snapshot();
    let best = stand;
    for (const m of moves) {
      applyMove(m.from[0], m.from[1], m.to[0], m.to[1]);
      const score = quiesce(alpha, beta, !isMax, qd - 1);
      restoreSnapshot(snap);
      if (isMax) {
        if (score > best) best = score;
        if (best > alpha) alpha = best;
      } else {
        if (score < best) best = score;
        if (best < beta) beta = best;
      }
      if (alpha >= beta) break;
    }
    return best;
  }

  // isMax === true  -> White to move (maximises the evaluation)
  // isMax === false -> Black to move (minimises it)
  function minimax(depth, alpha, beta, isMax, ply) {
    tick();
    if (halfmoveClock >= 100 || isInsufficientMaterial()) return 0;
    if (depth === 0) return cfg.quiesce ? quiesce(alpha, beta, isMax, 4) : evaluate();
    const color = isMax ? "w" : "b";
    const moves = orderedMoves(color);
    if (moves.length === 0) {
      // checkmate loses for the side to move (sooner mates score higher); no moves and no check = stalemate
      if (isCheck(color)) return isMax ? -MATE + ply : MATE - ply;
      return 0;
    }
    const snap = snapshot();
    let best = isMax ? -Infinity : Infinity;
    for (const m of moves) {
      applyMove(m.from[0], m.from[1], m.to[0], m.to[1]);
      const score = minimax(depth - 1, alpha, beta, !isMax, ply + 1);
      restoreSnapshot(snap);
      if (isMax) {
        if (score > best) best = score;
        if (best > alpha) alpha = best;
      } else {
        if (score < best) best = score;
        if (best < beta) beta = best;
      }
      if (beta <= alpha) break;
    }
    return best;
  }

  // Picks a move for `color` (default Black). `level` is "easy" | "medium" | "hard" (a number = fixed depth).
  function getBestMove(level, color) {
    color = color || "b";
    const isWhite = color === "w";
    cfg = typeof level === "number" ? { ...LEVELS.medium, maxDepth: level, timeMs: 0 } : LEVELS[level] || LEVELS.medium;

    let rootMoves = orderedMoves(color);
    if (rootMoves.length === 0) return null;
    if (cfg.randomChance && Math.random() < cfg.randomChance) {
      return rootMoves[Math.floor(Math.random() * rootMoves.length)];
    }

    const snap = snapshot();
    deadline = cfg.timeMs ? Date.now() + cfg.timeMs : Infinity;
    nodeCount = 0;
    let chosen = null; // best moves of the last *completed* depth

    try {
      for (let depth = 1; depth <= cfg.maxDepth; depth++) {
        let bestScore = isWhite ? -Infinity : Infinity;
        let best = [];
        for (const m of rootMoves) {
          applyMove(m.from[0], m.from[1], m.to[0], m.to[1]);
          let score;
          if (countOccurrences(positionKey()) >= 2) {
            score = 0; // this move would make a threefold repetition: the game would be drawn
          } else {
            // window just past the best score so moves that tie with it are still scored exactly
            score = isWhite
              ? minimax(depth - 1, bestScore - 1, Infinity, false, 1)
              : minimax(depth - 1, -Infinity, bestScore + 1, true, 1);
          }
          restoreSnapshot(snap);
          if (isWhite ? score > bestScore : score < bestScore) {
            bestScore = score;
            best = [m];
          } else if (score === bestScore) {
            best.push(m);
          }
        }
        chosen = best;
        rootMoves = best.concat(rootMoves.filter((m) => !best.includes(m))); // best first next time
        if (Math.abs(bestScore) > MATE - 100) break; // forced mate found, no need to look deeper
      }
    } catch (e) {
      restoreSnapshot(snap); // out of time: abandon the unfinished depth
      if (e !== TIME_UP) throw e;
    }
    const pool = chosen && chosen.length ? chosen : [rootMoves[0]];
    return pool[Math.floor(Math.random() * pool.length)]; // random choice among equally good moves
  }

  function render() {
    boardEl.innerHTML = "";
    const kingPos = getKingPos(turn);
    const inCheckKing = kingPos && isSquareAttacked(kingPos[0], kingPos[1], turn === "w" ? "b" : "w");

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = document.createElement("div");
        sq.className = "square";
        if ((r + c) % 2 === 0) sq.classList.add("light");
        else sq.classList.add("dark");
        sq.dataset.row = r;
        sq.dataset.col = c;
        const piece = getPiece(r, c);
        if (piece) {
          sq.textContent = PIECES[piece.type][piece.color] + "︎"; // ︎: keep the black pawn from rendering as an emoji
          sq.classList.add(piece.color === "w" ? "white" : "black");
        }
        if (selected && selected[0] === r && selected[1] === c) sq.classList.add("highlight");
        if (validMoves.some(([a, b]) => a === r && b === c)) sq.classList.add("move-target");
        if (kingPos && r === kingPos[0] && c === kingPos[1] && inCheckKing) sq.classList.add("check");
        if ((lastMoveFrom && r === lastMoveFrom[0] && c === lastMoveFrom[1]) || (lastMove && r === lastMove.toR && c === lastMove.toC)) sq.classList.add("last-move");
        boardEl.appendChild(sq);
      }
    }
  }

  function updateTurnLabel() {
    if (gameOver) return;
    if (turn === "w") turnLabel.textContent = "White to move";
    else turnLabel.textContent = "Black to move";
  }

  function showPromotion(fromR, fromC, toR, toC) {
    pendingPromotion = { fromR, fromC, toR, toC };
    promotionOverlay.classList.remove("hidden");
    const color = board[fromR][fromC].color;
    const options = ["Q", "R", "B", "N"];
    promotionPiecesEl.innerHTML = "";
    options.forEach((type) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "promotion-piece-btn";
      btn.textContent = PIECES[type][color] + "︎";
      btn.dataset.type = type;
      btn.addEventListener("click", () => {
        makeMove(fromR, fromC, toR, toC, type);
        promotionOverlay.classList.add("hidden");
        pendingPromotion = null;
        render();
        updateTurnLabel();
        afterMove();
      });
      promotionPiecesEl.appendChild(btn);
    });
  }

  function endGame(title, message, label) {
    gameOver = true;
    turnLabel.textContent = label;
    gameOverTitle.textContent = title;
    gameOverMessage.textContent = message;
    gameOverOverlay.classList.remove("hidden");
  }

  function afterMove() {
    positionHistory.push(positionKey());
    if (isCheckmate("w")) {
      endGame("Checkmate!", "Black wins.", "White is checkmated");
      return;
    }
    if (isCheckmate("b")) {
      endGame("Checkmate!", "White wins.", "Black is checkmated");
      return;
    }
    if (isStalemate(turn)) {
      endGame("Stalemate", "Draw — no legal moves and the king is not in check.", "Stalemate");
      return;
    }
    const drawReason = getDrawReason();
    if (drawReason) {
      endGame("Draw", DRAW_MESSAGES[drawReason], "Draw");
      return;
    }
    if (isCheck(turn)) {
      // just highlight king, label can say "Check"
      turnLabel.textContent = (turn === "w" ? "White" : "Black") + " is in check!";
    }

    if (mode === "ai" && turn === "b") {
      cancelAi();
      turnLabel.textContent = "Black is thinking…";
      aiTimer = setTimeout(() => {
        aiTimer = null;
        const move = getBestMove(aiLevel);
        if (move) {
          const piece = board[move.from[0]][move.from[1]];
          const isPromo = piece.type === "P" && (move.to[0] === 0 || move.to[0] === 7);
          if (isPromo) {
            makeMove(move.from[0], move.from[1], move.to[0], move.to[1], "Q");
          } else {
            makeMove(move.from[0], move.from[1], move.to[0], move.to[1]);
          }
          render();
          updateTurnLabel();
          afterMove();
        }
      }, 300);
    }
  }

  function onSquareClick(r, c) {
    if (gameOver || pendingPromotion) return;
    if (mode === "ai" && turn === "b") return;

    const piece = getPiece(r, c);
    if (selected) {
      const [sr, sc] = selected;
      if (validMoves.some(([tr, tc]) => tr === r && tc === c)) {
        const movingPiece = board[sr][sc];
        const isPromo = movingPiece.type === "P" && (r === 0 || r === 7);
        if (isPromo) {
          showPromotion(sr, sc, r, c);
          return;
        }
        makeMove(sr, sc, r, c);
        selected = null;
        validMoves = [];
        render();
        updateTurnLabel();
        afterMove();
        return;
      }
      selected = null;
      validMoves = [];
    }
    if (piece && piece.color === turn) {
      selected = [r, c];
      validMoves = getLegalMoves(r, c);
    }
    render();
  }

  function bindBoard() {
    boardEl.addEventListener("click", (e) => {
      const sq = e.target.closest(".square");
      if (!sq) return;
      const r = parseInt(sq.dataset.row, 10);
      const c = parseInt(sq.dataset.col, 10);
      onSquareClick(r, c);
    });
  }

  function showGame(m, level) {
    mode = m;
    if (level) aiLevel = level;
    modeScreen.classList.add("hidden");
    gameScreen.classList.remove("hidden");
    modeBadge.textContent = m === "ai" ? "Vs AI · " + LEVELS[aiLevel].label : "Vs Friend";
    initBoard();
    render();
    updateTurnLabel();
  }

  bindBoard(); // once only, otherwise every new game adds another click handler

  document.getElementById("vsFriendBtn").addEventListener("click", () => showGame("friend"));
  // "Vs AI" first asks for a difficulty
  document.getElementById("vsAiBtn").addEventListener("click", () => {
    modePrompt.classList.add("hidden");
    modeButtonsEl.classList.add("hidden");
    difficultyPicker.classList.remove("hidden");
  });
  [["easy", "diffEasyBtn"], ["medium", "diffMediumBtn"], ["hard", "diffHardBtn"]].forEach(([level, id]) => {
    document.getElementById(id).addEventListener("click", () => showGame("ai", level));
  });
  document.getElementById("diffBackBtn").addEventListener("click", resetModeScreen);

  document.getElementById("newGameBtn").addEventListener("click", () => {
    initBoard();
    render();
    updateTurnLabel();
    gameOverOverlay.classList.add("hidden");
  });

  document.getElementById("changeModeBtn").addEventListener("click", () => {
    cancelAi();
    resetModeScreen();
    modeScreen.classList.remove("hidden");
    gameScreen.classList.add("hidden");
    gameOverOverlay.classList.add("hidden");
  });

  document.getElementById("playAgainBtn").addEventListener("click", () => {
    resetModeScreen();
    modeScreen.classList.remove("hidden");
    gameScreen.classList.add("hidden");
    gameOverOverlay.classList.add("hidden");
  });
})();