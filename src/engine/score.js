// Scores each kind of work on value, feasibility and risk, and recommends how
// to automate it. Every number is computed here from the records; the AI is
// never asked to produce a figure. All assumptions live in one object so the
// business case can show them and a user can change them.

import { tokens } from './cluster.js';
import { STAGES } from './features.js';

export const DEFAULT_ASSUMPTIONS = {
  minutesPerTouch: 6,          // average handling time each time a person acts on a request
  hourlyCostZar: 320,          // fully loaded cost of a service-desk hour
  currency: 'ZAR',
  weeksPerMonth: 4.33,
  // Share of handling effort an automation removes, by recommendation
  effortRemoved: { automate: 0.8, assist: 0.5, improve: 0.2, human: 0 },
};

const RISK_RULES = [
  { flag: 'personal data', weight: 0.5, re: /(employee number|payslip|salary|irp5|tax certificate|id number|medical|address|leave balance|sick)/i },
  { flag: 'money', weight: 0.4, re: /(bank|salary|payment|invoice|overtime|deduction|refund|\bR\s?\d)/i },
  { flag: 'access rights', weight: 0.35, re: /(admin|access level|permission|licence|password|locked)/i },
  { flag: 'hard to undo', weight: 0.6, re: /(bank details|banking details|\bdelete|terminat|dismiss|\bwire\b|\beft\b)/i },
];

const quantile = (xs, q) => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo);
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (x, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

/** Share of resolution notes that follow the most common pattern (same content words, >=60% overlap). */
export function resolutionConsistency(texts) {
  const sets = texts.filter(Boolean).map((t) => new Set(tokens(t)));
  if (sets.length < 3) return 0;
  const jac = (a, b) => {
    let i = 0;
    for (const x of a) if (b.has(x)) i += 1;
    const u = a.size + b.size - i;
    return u ? i / u : 0;
  };
  let best = 0;
  for (const a of sets.slice(0, 60)) {
    const n = sets.filter((b) => jac(a, b) >= 0.6).length;
    if (n > best) best = n;
  }
  return best / sets.length;
}

export function riskOf(records) {
  const text = records.map((r) => `${r.summary}\n${r.description}`).join('\n');
  const flags = [];
  let score = 0;
  for (const rule of RISK_RULES) {
    const hits = records.filter((r) => rule.re.test(`${r.summary}\n${r.description}`)).length;
    if (hits / records.length >= 0.3) {
      flags.push(rule.flag);
      score = Math.max(score, rule.weight) + 0.1 * (flags.length - 1);
    }
  }
  return { score: Math.min(1, round(score, 2)), flags, sample: text.length > 0 };
}

/**
 * Score one cluster.
 * @param {object} c  cluster from cluster()
 * @param {number} days  length of the analysis window in days
 */
export function scoreCluster(c, days, a = DEFAULT_ASSUMPTIONS) {
  const recs = c.records.filter((r) => !r.cancelled);
  const done = recs.filter((r) => r.cycleHours != null);
  const touches = recs.map((r) => r.touches);
  const perMonth = (recs.length / days) * 7 * a.weeksPerMonth;
  const avgTouches = mean(touches);
  const sdTouches = Math.sqrt(mean(touches.map((t) => (t - avgTouches) ** 2)));
  const templated = mean(recs.map((r) => (r.templateKeys.length >= 2 ? 1 : 0)));
  const consistency = resolutionConsistency(done.map((r) => r.resolutionText));
  const escalation = mean(recs.map((r) => (r.escalated ? 1 : 0)));
  const waits = mean(recs.map((r) => (r.waits > 0 ? 1 : 0)));
  const reopen = mean(recs.map((r) => (r.reopened > 0 ? 1 : 0)));
  const variability = avgTouches ? Math.min(1, sdTouches / avgTouches) : 1;

  // Feasibility: how rule-based and repeatable is this work? 0..1
  const feasibility = round(
    0.35 * templated + 0.3 * consistency + 0.2 * (1 - escalation) + 0.15 * (1 - variability), 2);
  const risk = riskOf(recs);

  let recommendation;
  if (feasibility >= 0.6 && risk.score < 0.5) recommendation = 'automate';
  else if (feasibility >= 0.45) recommendation = 'assist';
  else if (templated < 0.5 && recs.length >= 5) recommendation = 'improve';
  else recommendation = 'human';

  const hoursPerMonth = (perMonth * avgTouches * a.minutesPerTouch) / 60;
  const saved = a.effortRemoved[recommendation];
  const valuePerMonth = hoursPerMonth * a.hourlyCostZar * saved;
  // Priority favours value, discounted for difficulty and risk.
  const priority = valuePerMonth * (0.5 + 0.5 * feasibility) * (1 - 0.4 * risk.score);

  // Where the time goes: average hours per request in each stage, and each stage's share.
  const timeIn = Object.fromEntries(STAGES.map((k) => [k, round(mean(recs.map((r) => (r.timeIn ? r.timeIn[k] : 0))), 2)]));
  const totalTime = STAGES.reduce((x, k) => x + timeIn[k], 0);
  const timeShare = Object.fromEntries(STAGES.map((k) => [k, totalTime ? round(timeIn[k] / totalTime, 2) : 0]));
  const bottleneck = STAGES.slice().sort((x, y) => timeIn[y] - timeIn[x])[0];

  return {
    id: c.id,
    label: c.label,
    project: c.project,
    requestType: c.requestType,
    volume: recs.length,
    perMonth: round(perMonth),
    medianCycleHours: round(quantile(done.map((r) => r.cycleHours), 0.5)),
    p90CycleHours: round(quantile(done.map((r) => r.cycleHours), 0.9)),
    open: recs.length - done.length,
    avgTouches: round(avgTouches),
    templatedShare: round(templated, 2),
    resolutionConsistency: round(consistency, 2),
    escalationRate: round(escalation, 2),
    waitRate: round(waits, 2),
    reopenRate: round(reopen, 2),
    feasibility,
    risk: risk.score,
    riskFlags: risk.flags,
    recommendation,
    timeIn,
    timeShare,
    bottleneck: totalTime ? bottleneck : null,
    hoursPerMonth: round(hoursPerMonth),
    hoursSavedPerMonth: round(hoursPerMonth * saved),
    valuePerMonth: Math.round(valuePerMonth),
    priority: Math.round(priority),
    examples: recs.slice(-3).map((r) => ({ key: r.key, summary: r.summary })),
    // What a pilot needs to recognise this kind of work and suggest a fix.
    signature: {
      project: c.project,
      requestType: c.requestType,
      words: topWords(recs),
      templateKeys: commonKeys(recs),
    },
    library: done.filter((r) => r.resolutionText).slice(-40).map((r) => ({
      key: r.key, words: tokens(`${r.summary} ${r.description}`).slice(0, 30), resolution: r.resolutionText,
    })),
    topResolution: mostCommonResolution(done.map((r) => r.resolutionText)),
  };
}

function topWords(recs) {
  const count = new Map();
  for (const r of recs) for (const t of new Set(tokens(r.summary))) count.set(t, (count.get(t) || 0) + 1);
  return [...count.entries()].filter(([, c]) => c >= Math.max(2, recs.length * 0.2))
    .sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
}

function commonKeys(recs) {
  const count = new Map();
  for (const r of recs) for (const k of new Set(r.templateKeys)) count.set(k, (count.get(k) || 0) + 1);
  return [...count.entries()].filter(([, c]) => c >= recs.length * 0.5).map(([k]) => k);
}

function mostCommonResolution(texts) {
  const counts = new Map();
  for (const t of texts.filter(Boolean)) counts.set(t, (counts.get(t) || 0) + 1);
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : '';
}

/** Score all clusters and rank them. */
export function rank(clusters, days, a = DEFAULT_ASSUMPTIONS) {
  return clusters
    .map((c) => scoreCluster(c, days, a))
    .filter((s) => s.volume >= 3)
    .sort((x, y) => y.priority - x.priority);
}
