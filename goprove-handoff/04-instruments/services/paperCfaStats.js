// 수기 연구: 사전·사후 설문의 확인적 요인분석(CFA) (관리자만, 2026-12-07 사용자 요청)
// 최대우도(ML) 추정, 요인 분산은 1로 고정(lavaan의 std.lv), 공분산은 N으로 나눈 값, χ² = N·F(lavaan 기본과 같음).
// 표준오차는 기대 정보 행렬(lavaan 기본). 학생별 설문 응답으로 화면에서 계산만 하고 저장하거나 보내지 않는다.
// 확인: Holzinger–Swineford 자료(301명, 3요인 9문항)에서 semopy 2.3.11·lavaan 안내서의 값과 같다(dev-tools 시험).

import { mean } from './paperAnalysis.js';
import { logGamma } from './paperSurveyStats.js';

// ── 행렬 ──
const zeros = (n, m = n) => Array.from({ length: n }, () => new Array(m).fill(0));
const matMul = (A, B) => {
  const n = A.length;
  const m = B[0].length;
  const k = B.length;
  const C = zeros(n, m);
  for (let i = 0; i < n; i += 1) for (let t = 0; t < k; t += 1) {
    const a = A[i][t];
    if (a) for (let j = 0; j < m; j += 1) C[i][j] += a * B[t][j];
  }
  return C;
};
function cholesky(A) {
  const n = A.length;
  const L = zeros(n);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      let s = A[i][j];
      for (let k = 0; k < j; k += 1) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (!(s > 1e-12)) return null;
        L[i][i] = Math.sqrt(s);
      } else L[i][j] = s / L[j][j];
    }
  }
  return L;
}
/** 대칭 양정치 행렬의 역행렬과 로그 행렬식. 양정치가 아니면 null */
function invertSpd(A) {
  const L = cholesky(A);
  if (!L) return null;
  const n = A.length;
  const inv = zeros(n);
  for (let c = 0; c < n; c += 1) {
    const y = new Array(n).fill(0);
    for (let i = 0; i < n; i += 1) {
      let s = i === c ? 1 : 0;
      for (let k = 0; k < i; k += 1) s -= L[i][k] * y[k];
      y[i] = s / L[i][i];
    }
    for (let i = n - 1; i >= 0; i -= 1) {
      let s = y[i];
      for (let k = i + 1; k < n; k += 1) s -= L[k][i] * inv[k][c];
      inv[i][c] = s / L[i][i];
    }
  }
  return { inv, logDet: 2 * L.reduce((s, row, i) => s + Math.log(row[i]), 0) };
}

// ── 분포 ──
/** 정규화한 아래쪽 불완전 감마 P(a, x) */
function gammaP(a, x) {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 500; n += 1) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-15) break;
    }
    return Math.min(1, sum * Math.exp(-x + a * Math.log(x) - logGamma(a)));
  }
  let b = x + 1 - a;
  let c = 1 / 1e-300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return Math.max(0, 1 - Math.exp(-x + a * Math.log(x) - logGamma(a)) * h);
}
/** 카이제곱 분포의 아래쪽 누적확률(비중심모수 ncp) */
function chiCdf(x, df, ncp = 0) {
  if (ncp <= 0) return gammaP(df / 2, x / 2);
  const half = ncp / 2;
  let total = 0;
  const top = Math.ceil(half + 12 * Math.sqrt(half) + 60);
  for (let j = 0; j <= top; j += 1) total += Math.exp(-half + j * Math.log(half) - logGamma(j + 1)) * gammaP(df / 2 + j, x / 2);
  return Math.min(1, total);
}
export const chiUpper = (x, df) => (df > 0 ? 1 - chiCdf(x, df) : null);
/** pchisq(x, df, ncp) = target인 ncp(누적확률은 ncp에 대해 줄어든다) */
function solveNcp(x, df, target) {
  if (chiCdf(x, df, 0) < target) return 0;
  let lo = 0;
  let hi = Math.max(10, x);
  while (chiCdf(x, df, hi) > target && hi < 1e6) hi *= 2;
  for (let i = 0; i < 100; i += 1) {
    const mid = (lo + hi) / 2;
    if (chiCdf(x, df, mid) > target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ── 자료 ──
/** N으로 나눈 공분산 행렬과 평균 */
export function covariance(rows) {
  const n = rows.length;
  const p = rows[0].length;
  const m = Array.from({ length: p }, (_, j) => rows.reduce((s, r) => s + r[j], 0) / n);
  const S = zeros(p);
  rows.forEach((r) => {
    for (let i = 0; i < p; i += 1) for (let j = 0; j <= i; j += 1) S[i][j] += (r[i] - m[i]) * (r[j] - m[j]);
  });
  for (let i = 0; i < p; i += 1) for (let j = 0; j <= i; j += 1) { S[i][j] /= n; S[j][i] = S[i][j]; }
  return { S, means: m };
}
const corrOf = (S) => S.map((row, i) => row.map((v, j) => v / Math.sqrt(S[i][i] * S[j][j])));

// ── 모형 ──
/**
 * 문항마다 요인 하나에만 적재하는 CFA. factorOf[i]: 문항 i의 요인 번호(0부터), k: 요인 수.
 * 매개변수(자연): λ(문항마다), θ(고유분산, >0), φ(요인 상관, 요인 분산은 1)
 */
function makeModel(S, factorOf, k) {
  const p = S.length;
  const pairs = [];
  for (let a = 0; a < k; a += 1) for (let b = a + 1; b < k; b += 1) pairs.push([a, b]);
  const q = 2 * p + pairs.length;
  const sigmaOf = (lam, theta, phi) => {
    const Sig = zeros(p);
    for (let i = 0; i < p; i += 1) for (let j = 0; j <= i; j += 1) {
      Sig[i][j] = lam[i] * lam[j] * phi[factorOf[i]][factorOf[j]] + (i === j ? theta[i] : 0);
      Sig[j][i] = Sig[i][j];
    }
    return Sig;
  };
  // 자유 벡터 u: [λ…, log θ…, φ…] ↔ 자연 매개변수. φ는 lavaan처럼 제한하지 않는다(1을 넘으면 부적절한 해로 알림)
  const unpack = (u) => {
    const lam = u.slice(0, p);
    const theta = u.slice(p, 2 * p).map(Math.exp);
    const phi = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (__, b) => (a === b ? 1 : 0)));
    pairs.forEach(([a, b], t) => { phi[a][b] = u[2 * p + t]; phi[b][a] = phi[a][b]; });
    return { lam, theta, phi };
  };
  const ref = invertSpd(S);
  const logDetS = ref ? ref.logDet : null;
  /** F_ML과 자연 매개변수에 대한 기울기 */
  const evaluate = ({ lam, theta, phi }) => {
    const Sig = sigmaOf(lam, theta, phi);
    const r = invertSpd(Sig);
    if (!r) return null;
    const SI = matMul(S, r.inv);
    let tr = 0;
    for (let i = 0; i < p; i += 1) tr += SI[i][i];
    const F = r.logDet + tr - logDetS - p;
    // G = Σ⁻¹(Σ − S)Σ⁻¹ = Σ⁻¹ − Σ⁻¹ S Σ⁻¹
    const ISI = matMul(r.inv, SI);
    const G = r.inv.map((row, i) => row.map((v, j) => v - ISI[i][j]));
    const gLam = lam.map((_, i) => {
      let s = 0;
      for (let j = 0; j < p; j += 1) s += G[i][j] * lam[j] * phi[factorOf[i]][factorOf[j]];
      return 2 * s;
    });
    const gTheta = theta.map((_, i) => G[i][i]);
    const gPhi = pairs.map(([a, b]) => {
      let s = 0;
      for (let i = 0; i < p; i += 1) if (factorOf[i] === a) for (let j = 0; j < p; j += 1) if (factorOf[j] === b) s += lam[i] * G[i][j] * lam[j];
      return 2 * s;
    });
    return { F, Sig, inv: r.inv, logDet: r.logDet, gLam, gTheta, gPhi };
  };
  const objective = (u) => {
    const nat = unpack(u);
    const e = evaluate(nat);
    if (!e || !Number.isFinite(e.F)) return { F: Infinity };
    const g = [...e.gLam, ...e.gTheta.map((v, i) => v * nat.theta[i]), ...e.gPhi];
    return { F: e.F, g };
  };
  return { p, k, q, pairs, unpack, evaluate, objective, sigmaOf, logDetS };
}

/** BFGS(기울기 공식, 되짚는 선 탐색) */
function bfgs(fn, x0, { maxIter = 3000, tol = 1e-9 } = {}) {
  const n = x0.length;
  let x = [...x0];
  let cur = fn(x);
  let H = zeros(n).map((row, i) => row.map((_, j) => (i === j ? 1 : 0)));
  let iter = 0;
  let restarted = false;
  const norm = (v) => Math.max(...v.map(Math.abs));
  for (; iter < maxIter && norm(cur.g) > tol; iter += 1) {
    const d = H.map((row) => -row.reduce((s, h, j) => s + h * cur.g[j], 0));
    let slope = d.reduce((s, v, i) => s + v * cur.g[i], 0);
    if (slope >= 0) { // 내려가는 방향이 아니면 처음부터
      H = zeros(n).map((row, i) => row.map((_, j) => (i === j ? 1 : 0)));
      d.forEach((_, i) => { d[i] = -cur.g[i]; });
      slope = d.reduce((s, v, i) => s + v * cur.g[i], 0);
    }
    const search = (dir, sl) => {
      let step = 1;
      for (let t = 0; t < 60; t += 1) {
        const xt = x.map((v, i) => v + step * dir[i]);
        const ft = fn(xt);
        if (Number.isFinite(ft.F) && ft.F <= cur.F + 1e-4 * step * sl) return { xn: xt, next: ft };
        step /= 2;
      }
      return null;
    };
    let found = search(d, slope);
    if (!found && !restarted) { // 곡률 추정이 나빠졌으면(경계 근처 등) 처음부터 가파른 쪽으로
      H = zeros(n).map((row, i) => row.map((_, j) => (i === j ? 1 : 0)));
      const sd = cur.g.map((v) => -v);
      found = search(sd, -cur.g.reduce((s, v) => s + v * v, 0));
      restarted = true;
    } else if (found) restarted = false;
    if (!found) break;
    const { xn, next } = found;
    const s = xn.map((v, i) => v - x[i]);
    const y = next.g.map((v, i) => v - cur.g[i]);
    const sy = s.reduce((a, v, i) => a + v * y[i], 0);
    if (sy > 1e-14) {
      const Hy = H.map((row) => row.reduce((a, h, j) => a + h * y[j], 0));
      const yHy = y.reduce((a, v, i) => a + v * Hy[i], 0);
      for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) {
        H[i][j] += ((sy + yHy) * s[i] * s[j]) / (sy * sy) - (Hy[i] * s[j] + s[i] * Hy[j]) / sy;
      }
    }
    const done = Math.abs(cur.F - next.F) < 1e-15 * Math.max(1, Math.abs(cur.F));
    x = xn;
    cur = next;
    if (done) break;
  }
  return { x, F: cur.F, g: cur.g, iter, gradMax: cur.g ? norm(cur.g) : Infinity };
}

/** 기대 정보 행렬로 구한 자연 매개변수의 표준오차(λ, θ, φ 순서) */
function standardErrors(model, nat, e, N, factorOf) {
  const { p, pairs } = model;
  const derivs = [];
  for (let i = 0; i < p; i += 1) { // ∂Σ/∂λ_i
    const D = zeros(p);
    for (let j = 0; j < p; j += 1) {
      const v = nat.lam[j] * nat.phi[factorOf[i]][factorOf[j]];
      D[i][j] += v;
      D[j][i] += v;
    }
    derivs.push(D);
  }
  for (let i = 0; i < p; i += 1) { const D = zeros(p); D[i][i] = 1; derivs.push(D); }
  pairs.forEach(([a, b]) => {
    const D = zeros(p);
    for (let i = 0; i < p; i += 1) for (let j = 0; j < p; j += 1) {
      if ((factorOf[i] === a && factorOf[j] === b) || (factorOf[i] === b && factorOf[j] === a)) D[i][j] = nat.lam[i] * nat.lam[j];
    }
    derivs.push(D);
  });
  const B = derivs.map((D) => matMul(e.inv, D));
  const q = B.length;
  const M = zeros(q);
  for (let a = 0; a < q; a += 1) for (let b = a; b < q; b += 1) {
    let s = 0;
    for (let i = 0; i < p; i += 1) for (let j = 0; j < p; j += 1) s += B[a][i][j] * B[b][j][i];
    M[a][b] = (N / 2) * s;
    M[b][a] = M[a][b];
  }
  const r = invertSpd(M);
  return r ? r.inv.map((row, i) => Math.sqrt(Math.max(0, row[i]))) : null;
}

/**
 * CFA 한 번. rows: 학생마다 문항 점수 배열, factors: [{ name, items: [문항 번호(0부터)] }]
 * 돌려줌: { ok, error, n, p, q, df, chi2, pvalue, cfi, tli, rmsea, rmseaLo, rmseaHi, srmr, aic, bic, loadings, phi, phiSe, theta, heywood, converged }
 */
export function fitCfa(rows, factors, { baseline = null } = {}) {
  const n = rows.length;
  const p = rows[0]?.length ?? 0;
  const factorOf = new Array(p).fill(-1);
  factors.forEach((f, a) => f.items.forEach((i) => { factorOf[i] = a; }));
  const k = factors.length;
  if (n <= p) return { ok: false, error: `학생 수(${n}명)가 문항 수(${p}개)보다 많아야 계산할 수 있습니다.`, n, p };
  const { S } = covariance(rows);
  const flat = S.map((row, i) => row[i]).map((v, i) => (v < 1e-12 ? i : -1)).filter((i) => i >= 0);
  if (flat.length) return { ok: false, error: '모든 학생이 같은 답을 고른 문항이 있어 계산할 수 없습니다.', flatItems: flat, n, p };
  const model = makeModel(S, factorOf, k);
  if (model.logDetS == null) return { ok: false, error: '문항끼리 너무 겹쳐(공분산 행렬이 양정치가 아님) 계산할 수 없습니다.', n, p };
  const R = corrOf(S);
  // 처음 값: 같은 요인 문항과의 평균 상관으로 적재량을 어림한다
  const start = [];
  for (let i = 0; i < p; i += 1) {
    const mates = factors[factorOf[i]].items.filter((j) => j !== i);
    const r = mates.length ? Math.max(0.05, mean(mates.map((j) => R[i][j]))) : 0.5;
    start.push(Math.sqrt(Math.min(0.95, r)) * Math.sqrt(S[i][i]));
  }
  for (let i = 0; i < p; i += 1) start.push(Math.log(Math.max(0.1 * S[i][i], S[i][i] - start[i] ** 2)));
  model.pairs.forEach(() => start.push(0.3));
  const best = bfgs(model.objective, start);
  if (!Number.isFinite(best.F)) return { ok: false, error: '해를 찾지 못했습니다.', n, p };
  const nat = model.unpack(best.x);
  // 요인의 방향: 적재량 합이 음수이면 그 요인을 뒤집는다(값의 뜻은 같음)
  factors.forEach((f, a) => {
    if (f.items.reduce((s, i) => s + nat.lam[i], 0) < 0) {
      f.items.forEach((i) => { nat.lam[i] = -nat.lam[i]; });
      for (let b = 0; b < k; b += 1) if (b !== a) { nat.phi[a][b] = -nat.phi[a][b]; nat.phi[b][a] = nat.phi[a][b]; }
    }
  });
  const e = model.evaluate(nat);
  const q = model.q;
  const df = (p * (p + 1)) / 2 - q;
  const chi2 = n * e.F;
  const tr = e.inv.reduce((s, row, i) => s + row.reduce((a, v, j) => a + v * S[j][i], 0), 0);
  const logL = (-n / 2) * (p * Math.log(2 * Math.PI) + e.logDet + tr);
  // 기준 모형(문항끼리 아무 관계 없음): Σ = diag(S)
  const nullChi = baseline ?? n * (S.reduce((s, row, i) => s + Math.log(row[i]), 0) - model.logDetS);
  const nullDf = (p * (p - 1)) / 2;
  const cfi = 1 - Math.max(chi2 - df, 0) / Math.max(nullChi - nullDf, chi2 - df, 1e-12);
  const tli = df > 0 ? (nullChi / nullDf - chi2 / df) / (nullChi / nullDf - 1) : null;
  const rmsea = df > 0 ? Math.sqrt(Math.max(chi2 - df, 0) / (df * n)) : null;
  const rmseaLo = df > 0 ? Math.sqrt(solveNcp(chi2, df, 0.95) / (n * df)) : null;
  const rmseaHi = df > 0 ? Math.sqrt(solveNcp(chi2, df, 0.05) / (n * df)) : null;
  const Rm = corrOf(e.Sig);
  let sq = 0;
  for (let i = 0; i < p; i += 1) for (let j = 0; j <= i; j += 1) sq += (R[i][j] - Rm[i][j]) ** 2;
  const srmr = Math.sqrt(sq / ((p * (p + 1)) / 2));
  const se = standardErrors(model, nat, e, n, factorOf);
  const loadings = nat.lam.map((l, i) => {
    const std = l / Math.sqrt(e.Sig[i][i]);
    return { item: i, factor: factorOf[i], est: l, se: se?.[i] ?? null, std, r2: std * std };
  });
  const phiSe = zeros(k);
  model.pairs.forEach(([a, b], t) => { phiSe[a][b] = se?.[2 * p + t] ?? null; phiSe[b][a] = phiSe[a][b]; });
  const heywood = nat.theta.map((t, i) => (t < 0.01 * S[i][i] ? i : -1)).filter((i) => i >= 0);
  // 부적절한 해: 요인 상관이 1 이상이거나 요인 상관 행렬이 양정치가 아님(영역을 서로 구별할 수 없다는 신호)
  const phiOver = model.pairs.filter(([a, b]) => Math.abs(nat.phi[a][b]) >= 1).map(([a, b]) => [a, b]);
  const phiNotPd = k > 1 && !cholesky(nat.phi);
  return {
    ok: true, n, p, q, df, chi2, pvalue: chiUpper(chi2, df), nullChi, nullDf, cfi, tli, rmsea, rmseaLo, rmseaHi, srmr,
    logL, aic: -2 * logL + 2 * q, bic: -2 * logL + q * Math.log(n),
    loadings, phi: nat.phi, phiSe, theta: nat.theta, thetaSe: se ? se.slice(p, 2 * p) : null, heywood, phiOver, phiNotPd,
    improper: heywood.length > 0 || phiOver.length > 0 || phiNotPd,
    converged: best.gradMax < 1e-5, iterations: best.iter, gradMax: best.gradMax,
  };
}

/** 영역마다 크론바흐 α(자료), 맥도널드 ω와 평균 분산 추출 AVE(CFA 결과), 문항-나머지 상관 */
export function reliability(rows, factors, fit) {
  const { S } = covariance(rows);
  const R = corrOf(S);
  return factors.map((f, a) => {
    const k = f.items.length;
    const total = f.items.reduce((s, i) => s + f.items.reduce((t, j) => t + S[i][j], 0), 0);
    const alpha = k > 1 && total > 1e-12 ? (k / (k - 1)) * (1 - f.items.reduce((s, i) => s + S[i][i], 0) / total) : null;
    const lam = fit?.ok ? f.items.map((i) => fit.loadings[i]) : [];
    const sumL = lam.reduce((s, l) => s + l.est, 0);
    const sumT = fit?.ok ? f.items.reduce((s, i) => s + fit.theta[i], 0) : 0;
    const omega = fit?.ok ? sumL ** 2 / (sumL ** 2 + sumT) : null;
    const ave = fit?.ok ? mean(lam.map((l) => l.std ** 2)) : null;
    // 문항과 같은 영역의 나머지 문항 합의 상관
    const itemRest = f.items.map((i) => {
      const rest = f.items.filter((j) => j !== i);
      const cov = rest.reduce((s, j) => s + S[i][j], 0);
      const varRest = rest.reduce((s, j) => s + rest.reduce((t, l) => t + S[j][l], 0), 0);
      return { item: i, r: varRest > 0 ? cov / Math.sqrt(S[i][i] * varRest) : null };
    });
    const inside = [];
    f.items.forEach((i, x) => f.items.slice(x + 1).forEach((j) => inside.push(R[i][j])));
    return { name: f.name, index: a, alpha, omega, ave, itemRest, meanR: inside.length ? mean(inside) : null };
  });
}

// ── 판정(흔히 쓰는 어림 기준. 작은 표본에서는 참고만) ──
export const FIT_RULES = [
  { id: 'cfi', label: 'CFI', good: (v) => v >= 0.95, ok: (v) => v >= 0.9, rule: '.95 이상 좋음, .90 이상 받아들일 만함' },
  { id: 'tli', label: 'TLI', good: (v) => v >= 0.95, ok: (v) => v >= 0.9, rule: '.95 이상 좋음, .90 이상 받아들일 만함' },
  { id: 'rmsea', label: 'RMSEA', good: (v) => v <= 0.06, ok: (v) => v <= 0.08, rule: '.06 이하 좋음, .08 이하 받아들일 만함, .10 넘으면 나쁨' },
  { id: 'srmr', label: 'SRMR', good: (v) => v <= 0.08, ok: (v) => v <= 0.1, rule: '.08 이하 좋음, .10 이하 받아들일 만함' },
];
export const fitGrade = (rule, v) => (v == null ? null : rule.good(v) ? 'good' : rule.ok(v) ? 'ok' : 'poor');

/** 4요인 모형과 1요인 모형의 χ² 차이 검정(1요인은 요인 상관을 모두 1로 묶은 모형) */
export function compareModels(four, one) {
  if (!four?.ok || !one?.ok) return null;
  const diff = one.chi2 - four.chi2;
  const ddf = one.df - four.df;
  return { diff, ddf, p: chiUpper(Math.max(diff, 0), ddf), aic: one.aic - four.aic, bic: one.bic - four.bic };
}

// ── 수기 연구 설문에 쓰기 ──
export const CFA_SETS = [
  { id: 'all', label: '모든 응답', desc: '그때 설문을 낸 학생 모두' },
  { id: 'noFlat', label: '같은 번호만 고른 응답 빼기', desc: '20문항을 모두 같은 번호로 고른 응답을 뺌' },
];
const flatAnswers = (a) => new Set(a).size === 1;
/**
 * 사전·사후 설문 각각의 4요인 CFA와 1요인 CFA, 신뢰도.
 * set: 미리 계산한 설문 통계의 묶음(요인과 문항 정의), filter: CFA_SETS의 id.
 * 사전과 사후는 따로 계산하며, 그때 설문을 낸 학생을 모두 쓴다(짝지은 비교가 아니므로).
 */
export function surveyCfa(surveys, set, filter = 'all') {
  const p = set.items.length;
  const factors = set.factors.slice(1).map((f) => ({ name: f.name, items: f.items.map((n) => n - 1) }));
  const whole = [{ name: '하나의 요인', items: Array.from({ length: p }, (_, i) => i) }];
  const one = (when) => {
    const answered = (surveys ?? []).map((s) => s[when]).filter((a) => Array.isArray(a) && a.length === p && a.every(Number.isFinite));
    const rows = answered.filter((a) => filter !== 'noFlat' || !flatAnswers(a));
    const flat = answered.filter(flatAnswers).length;
    if (rows.length < 3) return { when, n: rows.length, flat, four: { ok: false, error: '응답이 너무 적어 계산할 수 없습니다.' }, one: { ok: false }, rel: [] };
    const four = fitCfa(rows, factors);
    const g = fitCfa(rows, whole);
    return { when, n: rows.length, flat, four, one: g, compare: compareModels(four, g), rel: reliability(rows, factors, four) };
  };
  return { factors, items: set.items, filter, pre: one('pre'), post: one('post') };
}
