// Background jobs: a fresh discovery every day, and a development check endpoint.
import { runDiscovery } from './analysis.js';

export async function dailyDiscovery() {
  const d = await runDiscovery();
  console.log(`daily discovery: ${d.totals.requests} requests, ${d.opportunities.length} kinds of work, ${d.tookMs} ms`);
}

/** Development only. Returns aggregate scores (no ticket text) so CI can check the analysis. */
export async function devCheck() {
  const d = await runDiscovery();
  const body = {
    at: d.at, tookMs: d.tookMs, totals: d.totals,
    opportunities: d.opportunities.map(({ examples, topResolution, ...rest }) => rest),
  };
  return { statusCode: 200, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify(body) };
}
