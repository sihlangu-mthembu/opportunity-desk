// Runs a discovery: fetch history, build records, cluster, score, and save the result.
import { kvs } from '@forge/kvs';
import { fetchIssues } from './jira.js';
import { toRecord } from './engine/features.js';
import { cluster } from './engine/cluster.js';
import { rank, DEFAULT_ASSUMPTIONS } from './engine/score.js';
import { pilotResults } from './engine/results.js';
import { listPilots } from './pilot.js';

export const DEFAULT_SETTINGS = {
  projects: ['ITS', 'HR', 'FAC'],
  days: 30,
  ...DEFAULT_ASSUMPTIONS,
};

export async function getSettings() {
  const saved = (await kvs.get('settings')) || {};
  return { ...DEFAULT_SETTINGS, ...saved, effortRemoved: { ...DEFAULT_SETTINGS.effortRemoved, ...(saved.effortRemoved || {}) } };
}

export async function saveSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await kvs.set('settings', next);
  return next;
}

/** The analysis window actually covered: from the oldest request found to now, capped at `days`. */
function coveredDays(records, days) {
  if (!records.length) return days;
  const oldest = Math.min(...records.map((r) => new Date(r.created).getTime()));
  const span = (Date.now() - oldest) / 864e5;
  return Math.max(1, Math.min(days, span));
}

export async function runDiscovery() {
  const settings = await getSettings();
  const started = Date.now();
  const { issues, rtField } = await fetchIssues(settings);
  const records = issues.map((i) => toRecord(i, rtField));
  const days = coveredDays(records, settings.days);
  const ranked = rank(cluster(records), days, settings);
  // Past fixes are stored per kind of work (for pilots), not in the main result.
  for (const o of ranked) await kvs.set(`library:${o.id}`, o.library);
  const opportunities = ranked.map(({ library, ...rest }) => rest);
  const pilots = pilotResults(await listPilots(), records);
  const totals = {
    requests: records.length,
    days: Math.round(days * 10) / 10,
    hoursPerMonth: Math.round(opportunities.reduce((s, o) => s + o.hoursPerMonth, 0)),
    hoursSavedPerMonth: Math.round(opportunities.reduce((s, o) => s + o.hoursSavedPerMonth, 0)),
    valuePerMonth: Math.round(opportunities.reduce((s, o) => s + o.valuePerMonth, 0)),
  };
  const result = {
    at: new Date().toISOString(),
    tookMs: Date.now() - started,
    settings,
    totals,
    opportunities,
    pilots,
  };
  await kvs.set('discovery', result);
  return result;
}

export async function lastDiscovery() {
  return (await kvs.get('discovery')) || null;
}
