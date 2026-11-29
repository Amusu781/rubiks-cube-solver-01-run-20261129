// Kociemba two-phase Rubik's cube solver, written for make.fun's
// "Build the best Rubik's Cube solver, 29 November 2026" bounty.
// Reads MAKEFUN_INPUT_DIR/<id>/cube.txt (a 54-letter Kociemba facelet string)
// and writes MAKEFUN_OUTPUT_DIR/<id>/solution.txt (moves separated by spaces,
// half-turn metric: U, U2 and U' each count one move).
// One program answers all 10 cubes of a set inside one 60 s wall budget:
// pruning tables are built once, then each cube is solved to the shortest
// solution the remaining budget allows (first a solution of at most 22 moves,
// then shorter targets while time remains). A cube is scored against par,
// two moves under its scramble's length (14 to 16), so every move shorter
// is worth real points; the solver never leaves a cube unanswered.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const MOVE_NAME = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// The six face turns as cubie permutations and orientation changes
// (Kociemba's cubie model; corners URF UFL ULB UBR DFR DLF DBL DRB,
// edges UR UF UL UB DR DF DL DB FR FL BL BR).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
// Facelet indices of each corner (U/D facelet first) and edge (U/D facelet first),
// in Kociemba's facelet order U R F D L B, nine facelets a face, row by row.
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// One quarter turn of a face, corners and edges separately.
function turnCorners(cp, co, face) {
  const m = BASIC[face];
  const ncp = new Array(8), nco = new Array(8);
  for (let i = 0; i < 8; i++) { ncp[i] = cp[m.cp[i]]; nco[i] = (co[m.cp[i]] + m.co[i]) % 3; }
  return [ncp, nco];
}
function turnEdges(ep, eo, face) {
  const m = BASIC[face];
  const nep = new Array(12), neo = new Array(12);
  for (let i = 0; i < 12; i++) { nep[i] = ep[m.ep[i]]; neo[i] = (eo[m.ep[i]] + m.eo[i]) % 2; }
  return [nep, neo];
}
// Applies move m (0..17: face*3+power, power 0 a quarter turn, 1 a half, 2 a counter-quarter).
function applyMove(cp, co, ep, eo, m) {
  const face = (m / 3) | 0, times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    [cp, co] = turnCorners(cp, co, face);
    [ep, eo] = turnEdges(ep, eo, face);
  }
  return [cp, co, ep, eo];
}

// The cube a facelet string names, or null when it names none a cube can be in.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  let tc = 0, te = 0;
  for (let i = 0; i < 8; i++) tc += co[i];
  for (let i = 0; i < 12; i++) te += eo[i];
  if (tc % 3 !== 0 || te % 2 !== 0) return null;
  return { cp, co, ep, eo };
}

// ---- Two-phase coordinates ----
// Phase 1: twist (3^7), flip (2^11), slice (positions of the four UD-slice
// edges among the twelve, C(12,4) = 495). Phase 2, inside the subgroup where
// every cubie is oriented and the slice edges are in the slice: corner
// permutation (8!), permutation of the eight non-slice edges (8!), and the
// permutation of the four slice edges among the slice positions (4!).
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];
function permIndex(p) {
  let idx = 0;
  for (let i = 0; i < p.length; i++) {
    let c = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[p.length - 1 - i];
  }
  return idx;
}
function indexToPerm(idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx -= d * f;
    p[i] = avail.splice(d, 1)[0];
  }
  return p;
}
function twistOf(co) { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; }
function flipOf(eo) { let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + eo[i]; return f; }
const Cnk = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r; };
function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return Cnk(pos[3], 4) + Cnk(pos[2], 3) + Cnk(pos[1], 2) + Cnk(pos[0], 1);
}
function slicePositions(s) {
  const pos = [0, 0, 0, 0];
  let rem = s;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (Cnk(p + 1, k) <= rem) p++;
    pos[k - 1] = p;
    rem -= Cnk(p, k);
  }
  return pos;
}
const ID8 = [0, 1, 2, 3, 4, 5, 6, 7];
const ID12 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const Z8 = [0, 0, 0, 0, 0, 0, 0, 0];
const Z12 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
function twistRep(t) {
  const co = Z8.slice();
  let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return { cp: ID8.slice(), co, ep: ID12.slice(), eo: Z12.slice() };
}
function flipRep(f) {
  const eo = Z12.slice();
  let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f % 2; sum += eo[i]; f = (f / 2) | 0; }
  eo[11] = sum % 2;
  return { cp: ID8.slice(), co: Z8.slice(), ep: ID12.slice(), eo };
}
function sliceRep(s) {
  const pos = slicePositions(s);
  const ep = new Array(12);
  let other = 0, slice = 8;
  for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? slice++ : other++;
  return { cp: ID8.slice(), co: Z8.slice(), ep, eo: Z12.slice() };
}
function cpRep(i) { return { cp: indexToPerm(i, 8), co: Z8.slice(), ep: ID12.slice(), eo: Z12.slice() }; }
function epRep(i) { return { cp: ID8.slice(), co: Z8.slice(), ep: [...indexToPerm(i, 8), 8, 9, 10, 11], eo: Z12.slice() }; }
function slice2Rep(i) { return { cp: ID8.slice(), co: Z8.slice(), ep: [0, 1, 2, 3, 4, 5, 6, 7, ...indexToPerm(i, 4).map((x) => x + 8)], eo: Z12.slice() }; }

// The slice coordinate of the solved cube: the four slice edges sit at
// positions 8, 9, 10, 11, which this ranking numbers 494. Phase 1 aims
// there, not at 0: the subgroup is twist 0, flip 0, slice 494.
const SLICE_SOLVED = 494;
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
let TwistMove, FlipMove, SliceMove, CPMove, EPMove, Slice2Move;
let sliceTwistPrun, sliceFlipPrun, twistFlipPrun, cornSlicePrun, edgeSlicePrun;

function buildMoveTables() {
  TwistMove = new Int16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const r = twistRep(t);
    for (let m = 0; m < 18; m++) TwistMove[t * 18 + m] = twistOf(applyMove(r.cp, r.co, r.ep, r.eo, m)[1]);
  }
  FlipMove = new Int16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    const r = flipRep(f);
    for (let m = 0; m < 18; m++) FlipMove[f * 18 + m] = flipOf(applyMove(r.cp, r.co, r.ep, r.eo, m)[3]);
  }
  SliceMove = new Int16Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    const r = sliceRep(s);
    for (let m = 0; m < 18; m++) SliceMove[s * 18 + m] = sliceOf(applyMove(r.cp, r.co, r.ep, r.eo, m)[2]);
  }
  // Corner and edge permutation indices run to 40319, past Int16 range,
  // so these two tables need 32-bit storage (the twist/flip/slice tables
  // stay Int16: their indices are at most 2186, 2047, 495 and 23).
  CPMove = new Int32Array(40320 * 10);
  for (let i = 0; i < 40320; i++) {
    const r = cpRep(i);
    for (let k = 0; k < 10; k++) CPMove[i * 10 + k] = permIndex(applyMove(r.cp, r.co, r.ep, r.eo, P2[k])[0]);
  }
  EPMove = new Int32Array(40320 * 10);
  for (let i = 0; i < 40320; i++) {
    const r = epRep(i);
    for (let k = 0; k < 10; k++) EPMove[i * 10 + k] = permIndex(applyMove(r.cp, r.co, r.ep, r.eo, P2[k])[2].slice(0, 8));
  }
  Slice2Move = new Int16Array(24 * 10);
  for (let i = 0; i < 24; i++) {
    const r = slice2Rep(i);
    for (let k = 0; k < 10; k++) {
      const ep = applyMove(r.cp, r.co, r.ep, r.eo, P2[k])[2];
      Slice2Move[i * 10 + k] = permIndex([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8]);
    }
  }
}

// Breadth-first distances over a pair of coordinates: table[(a, b)] is the
// fewest moves that take (a, b) to the start pair, an admissible lower bound
// the search prunes with. Unreached pairs stay -1 and prune nothing.
function bfs2(n1, n2, mv1, mv2, mCount, start) {
  const n = n1 * n2;
  const t = new Int8Array(n).fill(-1);
  const q = new Int32Array(n);
  t[start] = 0; q[0] = start;
  let head = 0, tail = 1;
  // When n2 is a power of two the pair split is a shift and a mask, not a
  // division: the twist/flip table (n2 2048, 80M neighbour visits) needs it.
  const shift = (n2 & (n2 - 1)) === 0 ? Math.log2(n2) : -1;
  if (shift >= 0) {
    const mask = n2 - 1;
    while (head < tail) {
      const s = q[head++];
      const d = t[s] + 1;
      const a = s >> shift, b = s & mask;
      const ba = a * mCount, bb = b * mCount;
      for (let m = 0; m < mCount; m++) {
        const ns = (mv1[ba + m] << shift) | mv2[bb + m];
        if (t[ns] < 0) { t[ns] = d; q[tail++] = ns; }
      }
    }
    return t;
  }
  while (head < tail) {
    const s = q[head++];
    const d = t[s] + 1;
    const a = (s / n2) | 0, b = s - a * n2;
    const ba = a * mCount, bb = b * mCount;
    for (let m = 0; m < mCount; m++) {
      const ns = mv1[ba + m] * n2 + mv2[bb + m];
      if (t[ns] < 0) { t[ns] = d; q[tail++] = ns; }
    }
  }
  return t;
}

function initTables() {
  buildMoveTables();
  // Phase-1 tables measure the distance to the subgroup (twist 0, flip 0,
  // slice 494); phase-2 tables measure the distance to solved (0, 0, 0).
  // All three phase-1 tables prune together: twist/flip alone is the
  // strongest of them, and without it the phase-1 tree is far too wide.
  sliceTwistPrun = bfs2(2187, 495, TwistMove, SliceMove, 18, SLICE_SOLVED);
  sliceFlipPrun = bfs2(2048, 495, FlipMove, SliceMove, 18, SLICE_SOLVED);
  twistFlipPrun = bfs2(2187, 2048, TwistMove, FlipMove, 18, 0);
  cornSlicePrun = bfs2(40320, 24, CPMove, Slice2Move, 10, 0);
  edgeSlicePrun = bfs2(40320, 24, EPMove, Slice2Move, 10, 0);
}

// ---- Search ----
// Iterative-deepening two-phase search. Phase 1 walks the cube into the
// subgroup (every cubie oriented, slice edges in the slice) within 12 moves,
// trying phase 2 from every subgroup state it reaches; phase 2 then solves
// inside the subgroup. Both phases prune with the tables above and skip a
// face repeated twice running and opposite faces out of order (U before D,
// R before L, F before B), which only drops duplicate paths to the same cube.
const path = [];
let nodes = 0, nodeLimit = 0, abortFlag = false, deadline = 0;
let tw0 = 0, fl0 = 0, sl0 = 0;

function tick() {
  if ((nodes & 2047) === 0 && (nodes > nodeLimit || Date.now() > deadline)) abortFlag = true;
}

function dfs2(cp, ep, sl, depth, maxDepth, lastFace) {
  nodes++;
  tick();
  if (abortFlag) return false;
  if (cp === 0 && ep === 0 && sl === 0) return true;
  const rem = maxDepth - depth;
  if (rem === 0) return false;
  if (Math.max(cornSlicePrun[cp * 24 + sl], edgeSlicePrun[ep * 24 + sl]) > rem) return false;
  for (let k = 0; k < 10; k++) {
    const m = P2[k], f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 0 && f < lastFace && lastFace - f === 3) continue;
    path.push(m);
    if (dfs2(CPMove[cp * 10 + k], EPMove[ep * 10 + k], Slice2Move[sl * 10 + k], depth + 1, maxDepth, f)) return true;
    path.pop();
    if (abortFlag) return false;
  }
  return false;
}

// Phase-2 coordinates of the cube the phase-1 moves so far have reached:
// the phase-1 moves replayed on the scrambled cube this search started
// from (replaying them on a solved cube would answer a different cube).
let startCp, startCo, startEp, startEo;
function phase2Coords() {
  let cp = startCp.slice(), co = startCo.slice(), ep = startEp.slice(), eo = startEo.slice();
  for (const m of path) [cp, co, ep, eo] = applyMove(cp, co, ep, eo, m);
  return [permIndex(cp), permIndex(ep.slice(0, 8)), permIndex([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8])];
}

function dfs1(tw, fl, sl, depth, maxDepth, maxLen, lastFace) {
  nodes++;
  tick();
  if (abortFlag) return false;
  if (tw === 0 && fl === 0 && sl === SLICE_SOLVED && maxLen - path.length >= 0) {
    const [cp, ep, s2] = phase2Coords();
    if (dfs2(cp, ep, s2, 0, maxLen - path.length, -1)) return true;
    if (abortFlag) return false;
  }
  const rem = maxDepth - depth;
  if (rem === 0) return false;
  const h1 = sliceTwistPrun[tw * 495 + sl];
  const h2 = sliceFlipPrun[fl * 495 + sl];
  const h3 = twistFlipPrun[tw * 2048 + fl];
  if (h1 > rem || h2 > rem || h3 > rem) return false;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 0 && f < lastFace && lastFace - f === 3) continue;
    path.push(m);
    if (dfs1(TwistMove[tw * 18 + m], FlipMove[fl * 18 + m], SliceMove[sl * 18 + m], depth + 1, maxDepth, maxLen, f)) return true;
    path.pop();
    if (abortFlag) return false;
  }
  return false;
}

// One bounded search for a solution of at most maxLen moves. Phase-1 depth
// is tried shallow first (d1 = 0, 1, 2, ...): a depth-first walk that dives
// straight to depth 12 would spend its whole budget on deep phase-1 states
// whose phase-2 allowance is nearly used up, before ever trying the
// balanced splits where the short solutions live.
function search(maxLen, budget, dl) {
  nodes = 0; nodeLimit = budget; deadline = dl; abortFlag = false;
  for (let d1 = 0; d1 <= 12; d1++) {
    path.length = 0;
    if (dfs1(tw0, fl0, sl0, 0, d1, maxLen, -1)) return { status: 'found', moves: path.slice() };
    if (abortFlag) return { status: 'aborted' };
  }
  return { status: 'none' };
}

// First any solution of at most 22 moves, then shorter and shorter targets
// while the cube's budget lasts; a target search that finishes without a
// solution proves the current best is optimal, so the loop stops there.
function solveCube(cube, cubeDeadline) {
  startCp = cube.cp; startCo = cube.co; startEp = cube.ep; startEo = cube.eo;
  tw0 = twistOf(cube.co); fl0 = flipOf(cube.eo); sl0 = sliceOf(cube.ep);
  // Node budgets are set far above what the time budget allows: the clock,
  // not a node count, is the binding limit, because a shorter target can
  // need millions of nodes to find (and millions more to prove absent).
  const first = search(22, 1e9, cubeDeadline);
  if (first.status !== 'found') return null;
  let best = first.moves;
  while (best.length > 14 && Date.now() < cubeDeadline - 50) {
    const r = search(best.length - 1, 1e9, cubeDeadline);
    if (r.status === 'found') { best = r.moves; continue; }
    break;
  }
  return best;
}

// ---- Main ----
const START = Date.now();
const WALL = 54000; // ms of the 60 s wall this program spends; the rest is margin
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
let ids = [];
try {
  ids = readdirSync(I, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
} catch { ids = []; }
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const outDir = join(O, id);
  mkdirSync(outDir, { recursive: true }); // the output directory first, before any file is written
  let text = '\n';
  try {
    const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube !== null) {
      const remain = START + WALL - Date.now();
      const budget = Math.max(200, Math.min(6000, Math.floor(remain / (ids.length - k))));
      const moves = solveCube(cube, Date.now() + budget);
      if (moves) text = moves.map(MOVE_NAME).join(' ') + '\n';
    }
  } catch { /* keep the empty solution: an unanswered instance scores 0, a crash scores 0 everywhere */ }
  writeFileSync(join(outDir, 'solution.txt'), text);
}
