// Rovo actions. Every figure they return is computed by code; the agent only writes the words.
import { lastDiscovery, runDiscovery } from './analysis.js';
import { writeCase } from './businessCase.js';
import { caseNumbers } from './engine/report.js';
import { writeRoadmap, writeRegister } from './pages.js';
import { startPilot, listPilots } from './pilot.js';

const brief = (o) => ({
  id: o.id, kindOfWork: o.label, requestsPerMonth: o.perMonth, touchesPerRequest: o.avgTouches,
  medianHoursToResolve: o.medianCycleHours, feasibility: o.feasibility, risk: o.risk, riskFlags: o.riskFlags,
  recommendation: o.recommendation, hoursSavedPerMonth: o.hoursSavedPerMonth, valuePerMonthZar: o.valuePerMonth,
});

async function discovery() {
  return (await lastDiscovery()) || runDiscovery();
}

/** Accept an id or a name ("password resets") and return the best match. */
async function find(ref) {
  const d = await discovery();
  const q = String(ref || '').toLowerCase();
  const o = d.opportunities.find((x) => x.id.toLowerCase() === q)
    || d.opportunities.find((x) => x.label.toLowerCase().includes(q))
    || d.opportunities.find((x) => q.split(/\W+/).filter((w) => w.length > 3).some((w) => x.label.toLowerCase().includes(w)));
  return { d, o };
}

export async function listOpportunities() {
  const d = await discovery();
  return {
    analysedRequests: d.totals.requests, days: d.totals.days,
    assumptions: { minutesPerTouch: d.settings.minutesPerTouch, hourlyCostZar: d.settings.hourlyCostZar },
    totals: d.totals,
    opportunities: d.opportunities.slice(0, 12).map(brief),
  };
}

export async function getOpportunity(payload) {
  const { o } = await find(payload.opportunity);
  if (!o) return { error: 'No kind of work matches that. Use list-opportunities to see the names.' };
  return { ...brief(o), measures: {
    p90HoursToResolve: o.p90CycleHours, structuredFormShare: o.templatedShare, sameFixShare: o.resolutionConsistency,
    escalationRate: o.escalationRate, askedForMoreInfoRate: o.waitRate, reopenRate: o.reopenRate,
  }, mostCommonFix: o.topResolution, examples: o.examples, businessCase: caseNumbers(o) };
}

export async function createBusinessCase(payload) {
  const { o, d } = await find(payload.opportunity);
  if (!o) return { error: 'No kind of work matches that. Use list-opportunities to see the names.' };
  const page = await writeCase(o, d, payload.executiveSummary);
  return { created: true, title: page.title, url: page.url };
}

export async function startShadowPilot(payload) {
  const { o } = await find(payload.opportunity);
  if (!o) return { error: 'No kind of work matches that. Use list-opportunities to see the names.' };
  return startPilot(o);
}

export async function getPilotResults() {
  const d = await runDiscovery();
  return { pilots: d.pilots, note: 'Approval rate and after-figures cover only requests where a suggestion was decided.' };
}

export async function listRunningPilots() {
  return (await listPilots()).map((p) => ({ id: p.id, label: p.label, status: p.status, startedAt: p.startedAt }));
}

export async function createRoadmap() {
  const page = await writeRoadmap(await discovery());
  return { created: true, title: page.title, url: page.url };
}

export async function createGovernanceRegister() {
  const page = await writeRegister(await runDiscovery());
  return { created: true, title: page.title, url: page.url };
}
