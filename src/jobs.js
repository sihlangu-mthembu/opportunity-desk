// Background jobs: a fresh discovery every day, and a development check endpoint.
import { runDiscovery, lastDiscovery } from './analysis.js';
import { writeCase } from './businessCase.js';
import { startPilot, stopPilot } from './pilot.js';
import { writeRoadmap, writeRegister } from './pages.js';

export async function dailyDiscovery() {
  const d = await runDiscovery();
  console.log(`daily discovery: ${d.totals.requests} requests, ${d.opportunities.length} kinds of work, ${d.tookMs} ms`);
}

const json = (body) => ({ statusCode: 200, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify(body) });

/** Development only. Returns aggregate scores (no ticket text) so CI can check the analysis. */
export async function devCheck(event) {
  const q = (event && event.queryParameters) || {};
  const action = q.do && q.do[0];
  try {
    if (action === 'stop') return json(await stopPilot(q.id && q.id[0]));
    if (action === 'roadmap') return json(await writeRoadmap(await runDiscovery()));
    if (action === 'register') return json(await writeRegister(await runDiscovery()));
    if (action === 'case' || action === 'pilot') {
      const d = await lastDiscovery();
      const o = d.opportunities.find((x) => x.label.toLowerCase().includes((q.match && q.match[0]) || ''));
      if (!o) return json({ error: 'no match' });
      return json(action === 'case' ? await writeCase(o, d) : await startPilot(o));
    }
    const d = await runDiscovery();
    return json({
      at: d.at, tookMs: d.tookMs, totals: d.totals, pilots: d.pilots,
      opportunities: d.opportunities.map(({ examples, topResolution, ...rest }) => rest),
    });
  } catch (e) {
    return json({ error: String(e.message || e) });
  }
}
