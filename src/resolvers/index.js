// Backend functions the Opportunity Desk page and issue panel call with invoke().
import Resolver from '@forge/resolver';
import { runDiscovery, lastDiscovery, getSettings, saveSettings } from '../analysis.js';
import { serviceDeskProjects } from '../jira.js';
import { writeCase } from '../businessCase.js';
import { caseNumbers } from '../engine/report.js';
import { writeRoadmap, writeRegister } from '../pages.js';
import { startPilot, stopPilot, getProperty, decide } from '../pilot.js';

const resolver = new Resolver();
const fail = (e) => { console.error(e); return { error: String((e && e.message) || e) }; };

async function findOpportunity(id) {
  const d = await lastDiscovery();
  const o = d && d.opportunities.find((x) => x.id === id);
  if (!o) throw new Error('That kind of work is not in the latest discovery. Run discovery again.');
  return { o, d };
}

resolver.define('getDiscovery', async () => lastDiscovery());

resolver.define('runDiscovery', async () => {
  try { return await runDiscovery(); } catch (e) { return fail(e); }
});

resolver.define('getSettings', async () => ({ settings: await getSettings(), projects: await serviceDeskProjects() }));

resolver.define('saveSettings', async ({ payload }) => {
  const patch = {};
  if (Array.isArray(payload.projects) && payload.projects.length) patch.projects = payload.projects.slice(0, 20);
  for (const k of ['days', 'minutesPerTouch', 'hourlyCostZar']) {
    const v = Number(payload[k]);
    if (Number.isFinite(v) && v > 0) patch[k] = v;
  }
  return saveSettings(patch);
});

resolver.define('caseNumbers', async ({ payload }) => {
  try { const { o } = await findOpportunity(payload.id); return caseNumbers(o); } catch (e) { return fail(e); }
});

resolver.define('writeBusinessCase', async ({ payload }) => {
  try { const { o, d } = await findOpportunity(payload.id); return await writeCase(o, d); } catch (e) { return fail(e); }
});

resolver.define('startPilot', async ({ payload }) => {
  try { const { o } = await findOpportunity(payload.id); return await startPilot(o); } catch (e) { return fail(e); }
});

resolver.define('stopPilot', async ({ payload }) => {
  try { return await stopPilot(payload.id); } catch (e) { return fail(e); }
});

resolver.define('writeRoadmap', async () => {
  try { const d = await lastDiscovery(); if (!d) throw new Error('Run discovery first.'); return await writeRoadmap(d); } catch (e) { return fail(e); }
});

resolver.define('writeRegister', async () => {
  try { const d = await runDiscovery(); return await writeRegister(d); } catch (e) { return fail(e); }
});

// Issue panel
resolver.define('getSuggestion', async ({ context }) => {
  const key = context.extension && context.extension.issue && context.extension.issue.key;
  return key ? { key, suggestion: await getProperty(key) } : { key: null, suggestion: null };
});

resolver.define('decide', async ({ payload, context }) => {
  const key = context.extension && context.extension.issue && context.extension.issue.key;
  try { return await decide(key, { ...payload, accountId: context.accountId }); } catch (e) { return fail(e); }
});

export const handler = resolver.getDefinitions();
