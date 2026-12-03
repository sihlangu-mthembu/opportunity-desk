// Backend functions the Opportunity Desk page calls with invoke().
import Resolver from '@forge/resolver';
import { runDiscovery, lastDiscovery, getSettings, saveSettings } from '../analysis.js';
import { serviceDeskProjects } from '../jira.js';

const resolver = new Resolver();

resolver.define('getDiscovery', async () => lastDiscovery());

resolver.define('runDiscovery', async () => {
  try {
    return await runDiscovery();
  } catch (e) {
    console.error('discovery failed', e);
    return { error: String(e.message || e) };
  }
});

resolver.define('getSettings', async () => ({
  settings: await getSettings(),
  projects: await serviceDeskProjects(),
}));

resolver.define('saveSettings', async ({ payload }) => {
  const patch = {};
  if (Array.isArray(payload.projects) && payload.projects.length) patch.projects = payload.projects.slice(0, 20);
  for (const k of ['days', 'minutesPerTouch', 'hourlyCostZar']) {
    const v = Number(payload[k]);
    if (Number.isFinite(v) && v > 0) patch[k] = v;
  }
  return saveSettings(patch);
});

export const handler = resolver.getDefinitions();
