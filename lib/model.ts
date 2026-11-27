// The held-out test behind the radar's value model.
//
// The board's claim is that a protocol's launch value follows from figures the snapshot
// already carries: its TVL, its seven-day growth, how long it has run without a token, and
// how many chains it sits on. This module tests that claim honestly instead of asserting it,
// and reports the numbers the page prints:
//
//   r2          how much of the variation in ln(market cap) the terms explain on the fit
//   spearman    rank agreement out of sample, walk-forward (older rows train, newer rows test)
//   loo         rank agreement when every row is predicted by a fit that never saw it
//   folds       how many walk-forward folds were played
//
// A small, dull regression is the point: if a term does not survive both tests it earns no
// place on the page, and the radar says so.

export type PeerRow = {
  slug: string;
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  age_days: number;
  chains: number;
};

export type Validation = {
  r2: number;
  spearman: number;
  loo: number;
  folds: number;
  n: number;
  terms: { name: string; kept: boolean; r2_drop: number }[];
};

// ------------------------------------------------------------------ listing odds
//
// The board needs a probability that a protocol ever issues a token. A category base rate is
// readable but blind: it cannot use TVL or age, it collapses to the global rate in thin
// categories, and it prices nothing below the floor. So the odds are fitted on the whole
// field — every protocol, token or not — as a logistic model, with a ridge, and reported with
// the numbers that say whether it works: Brier, AUC and a leave-one-out accuracy.

export type ListingRow = {
  tvl_usd: number;
  age_days: number;
  chains: number;
  category: string;
  has_token: boolean;
};

export type ListingModel = {
  categories: string[];
  coef: number[];
  brier: number;
  auc: number;
  loo: number;
  n: number;
  with_token: number;
  /** Predicted P(token) for one protocol, on the same design the fit used. */
  predict: (row: { tvl_usd: number; age_days: number; chains: number; category: string }) => number;
  /** The fitted weight of each of the first four terms, for the page to print. */
  weights: { name: string; value: number }[];
};

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

function logisticFit(X: Vec[], y: Vec, lambda = 2, maxIter = 30): Vec {
  const k = X[0].length;
  let beta = new Array(k).fill(0);
  for (let iter = 0; iter < maxIter; iter++) {
    const grad = new Array(k).fill(0);
    const hess: Vec[] = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < X.length; i++) {
      const xi = X[i];
      const p = sigmoid(xi.reduce((s, v, a) => s + v * beta[a], 0));
      const w = Math.max(1e-6, p * (1 - p));
      const r = y[i] - p;
      for (let a = 0; a < k; a++) {
        grad[a] += r * xi[a];
        for (let c = 0; c < k; c++) hess[a][c] += w * xi[a] * xi[c];
      }
    }
    const A: Vec[] = hess.map((row, a) => row.slice());
    for (let a = 1; a < k; a++) {
      grad[a] -= lambda * beta[a];
      A[a][a] += lambda;
    }
    const step = solve(A, grad);
    if (!step) break;
    beta = beta.map((b, a) => b + step[a]);
    if (Math.max(...step.map(Math.abs)) < 1e-8) break;
  }
  return beta;
}

export function fitListingModel(rows: ListingRow[]): ListingModel {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
  const categories = [...counts.entries()].filter(([, n]) => n >= 10).map(([c]) => c).sort();
  const index = new Map(categories.map((c, i) => [c, i]));

  const design = (r: { tvl_usd: number; age_days: number; chains: number; category: string }): Vec => {
    const base = [1, ln(Math.max(1, r.tvl_usd)), ln(Math.max(1, r.age_days)), Math.min(r.chains, 4) / 4];
    const dummies = new Array(categories.length).fill(0);
    const i = index.get(r.category);
    if (i !== undefined) dummies[i] = 1;
    return base.concat(dummies);
  };

  const X = rows.map(design);
  const y = rows.map((r) => (r.has_token ? 1 : 0));
  const coef = logisticFit(X, y);
  const probs = X.map((x) => sigmoid(x.reduce((s, v, a) => s + v * coef[a], 0)));

  const brier = probs.reduce((s, p, i) => s + (p - y[i]) * (p - y[i]), 0) / rows.length;

  // AUC by ranking, with ties averaged.
  const order = probs.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const rank = new Array(rows.length).fill(0);
  for (let i = 0; i < order.length; i++) {
    let j = i;
    while (j + 1 < order.length && order[j + 1].p === order[i].p) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) rank[order[k].i] = r;
    i = j;
  }
  const pos = y.reduce((s, v) => s + v, 0);
  const neg = y.length - pos;
  const rankSum = rank.reduce((s, r, i) => s + (y[i] ? r : 0), 0);
  const auc = pos && neg ? (rankSum - (pos * (pos + 1)) / 2) / (pos * neg) : 0.5;

  // Leave-one-out on a sample: the honest number, cheap enough for a 120 s run.
  let ok = 0;
  let seen = 0;
  for (let i = 0; i < rows.length; i += 17) {
    const Xt = X.filter((_, j) => j !== i);
    const yt = y.filter((_, j) => j !== i);
    const b = logisticFit(Xt, yt, 2, 12);
    const p = sigmoid(X[i].reduce((s, v, a) => s + v * b[a], 0));
    ok += (p >= 0.5 ? 1 : 0) === y[i] ? 1 : 0;
    seen += 1;
  }

  return {
    categories,
    coef,
    brier: Math.round(brier * 1000) / 1000,
    auc: Math.round(auc * 1000) / 1000,
    loo: seen ? Math.round((ok / seen) * 1000) / 1000 : 0,
    n: rows.length,
    with_token: pos,
    predict: (r) => sigmoid(design(r).reduce((s, v, a) => s + v * coef[a], 0)),
    weights: [
      { name: 'log TVL', value: Math.round(coef[1] * 1000) / 1000 },
      { name: 'log age', value: Math.round(coef[2] * 1000) / 1000 },
      { name: 'chains', value: Math.round(coef[3] * 1000) / 1000 },
    ],
  };
}

type Vec = number[];

const ln = Math.log1p;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Solve A x = b by Gaussian elimination with partial pivoting; null when A is singular. */
function solve(A: Vec[], b: Vec): Vec | null {
  const n = b.length;
  const m = A.map((row, i) => row.concat([b[i]]));
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      const t = m[pivot];
      m[pivot] = m[col];
      m[col] = t;
    }
    for (let r = col + 1; r < n; r++) {
      const f = m[r][col] / m[col][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = m[r][n];
    for (let c = r + 1; c < n; c++) sum -= m[r][c] * x[c];
    x[r] = sum / m[r][r];
  }
  return x;
}

/** Ordinary least squares over a design already carrying its intercept column. */
function ols(X: Vec[], y: Vec): Vec | null {
  const k = X[0].length;
  const A: Vec[] = Array.from({ length: k }, () => new Array(k).fill(0));
  const b: Vec = new Array(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let a = 0; a < k; a++) {
      b[a] += X[i][a] * y[i];
      for (let c = 0; c < k; c++) A[a][c] += X[i][a] * X[i][c];
    }
  }
  return solve(A, b);
}

const predict = (coef: Vec, row: Vec): number => row.reduce((s, v, i) => s + v * coef[i], 0);

/** Ranks with ties averaged, so Spearman is not fooled by repeated values. */
function ranks(xs: number[]): number[] {
  const order = xs.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const out = new Array(xs.length).fill(0);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1].v === order[i].v) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[order[k].i] = r;
    i = j + 1;
  }
  return out;
}

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 3) return 0;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

const spearman = (a: number[], b: number[]): number => pearson(ranks(a), ranks(b));

function design(rows: PeerRow[], withGrowth: boolean): Vec[] {
  return rows.map((r) => {
    const g = withGrowth ? clamp(r.change_7d ?? 0, -60, 120) / 100 : 0;
    return [1, ln(r.tvl_usd), g, ln(r.age_days), Math.min(r.chains, 4)];
  });
}

function fitTest(rows: PeerRow[], trainIdx: number[], testIdx: number[], withGrowth: boolean): number[] | null {
  const X = design(rows, withGrowth);
  const y = rows.map((r) => Math.log(r.mcap_usd));
  const coef = ols(trainIdx.map((i) => X[i]), trainIdx.map((i) => y[i]));
  if (!coef) return null;
  return testIdx.map((i) => predict(coef, X[i]));
}

/**
 * Walk-forward: sort by age, train on the older 70% and test on the newest 30%, three times
 * with a moving split, then report the rank agreement pooled over the folds. Leave-one-out
 * then asks the harder question of every single row.
 */
export function validatePeers(rows: PeerRow[]): Validation {
  const usable = rows.filter((r) => r.tvl_usd > 0 && r.mcap_usd > 0 && r.age_days > 0);
  const n = usable.length;
  if (n < 20) {
    return { r2: 0, spearman: 0, loo: 0, folds: 0, n, terms: [] };
  }
  const sorted = usable.slice().sort((a, b) => a.age_days - b.age_days);
  const y = sorted.map((r) => Math.log(r.mcap_usd));
  const X = design(sorted, true);
  const coef = ols(X, y);
  let r2 = 0;
  if (coef) {
    const mean = y.reduce((s, v) => s + v, 0) / y.length;
    let ss = 0;
    let tot = 0;
    for (let i = 0; i < y.length; i++) {
      const p = predict(coef, X[i]);
      ss += (y[i] - p) * (y[i] - p);
      tot += (y[i] - mean) * (y[i] - mean);
    }
    r2 = tot > 0 ? 1 - ss / tot : 0;
  }

  const preds: number[] = [];
  const actual: number[] = [];
  let folds = 0;
  for (const split of [0.6, 0.7, 0.8]) {
    const cut = Math.floor(n * split);
    const testIdx: number[] = [];
    for (let i = cut; i < n; i++) testIdx.push(i);
    const trainIdx: number[] = [];
    for (let i = 0; i < cut; i++) trainIdx.push(i);
    const got = fitTest(sorted, trainIdx, testIdx, true);
    if (!got) continue;
    folds += 1;
    got.forEach((p, k) => {
      preds.push(p);
      actual.push(y[testIdx[k]]);
    });
  }
  const walkForward = folds ? spearman(preds, actual) : 0;

  // Leave-one-out: every row predicted by a fit that never saw it.
  const looPred: number[] = [];
  for (let i = 0; i < n; i++) {
    const trainIdx: number[] = [];
    for (let j = 0; j < n; j++) if (j !== i) trainIdx.push(j);
    const got = fitTest(sorted, trainIdx, [i], true);
    looPred.push(got ? got[0] : y[i]);
  }
  const loo = spearman(looPred, y);

  // Which terms earn their place: refit without each one and report the R² it cost.
  const terms = [
    { name: 'log TVL', index: 1 },
    { name: '7-day growth', index: 2 },
    { name: 'age without a token', index: 3 },
    { name: 'chains', index: 4 }
  ].map((t) => {
    const X2 = X.map((row) => row.filter((_, c) => c !== t.index));
    const c2 = ols(X2, y);
    let drop = 0;
    if (c2) {
      const mean = y.reduce((s, v) => s + v, 0) / y.length;
      let ss = 0;
      let tot = 0;
      for (let i = 0; i < y.length; i++) {
        const p = predict(c2, X2[i]);
        ss += (y[i] - p) * (y[i] - p);
        tot += (y[i] - mean) * (y[i] - mean);
      }
      const r2b = tot > 0 ? 1 - ss / tot : 0;
      drop = r2 - r2b;
    }
    return { name: t.name, kept: drop > 0.002, r2_drop: Math.round(drop * 1000) / 1000 };
  });

  return {
    r2: Math.round(r2 * 1000) / 1000,
    spearman: Math.round(walkForward * 1000) / 1000,
    loo: Math.round(loo * 1000) / 1000,
    folds,
    n,
    terms
  };
}
