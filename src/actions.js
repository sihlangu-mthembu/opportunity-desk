// Rovo actions. Each returns figures computed by code; the agent only writes the words.
import { lastDiscovery, runDiscovery } from './analysis.js';

const pick = (o) => ({
  id: o.id, kindOfWork: o.label, requestsPerMonth: o.perMonth, touchesPerRequest: o.avgTouches,
  medianHoursToResolve: o.medianCycleHours, feasibility: o.feasibility, risk: o.risk, riskFlags: o.riskFlags,
  recommendation: o.recommendation, hoursSavedPerMonth: o.hoursSavedPerMonth, valuePerMonthZar: o.valuePerMonth,
});

export async function listOpportunities() {
  const d = (await lastDiscovery()) || (await runDiscovery());
  return {
    analysedRequests: d.totals.requests, days: d.totals.days, assumptions: {
      minutesPerTouch: d.settings.minutesPerTouch, hourlyCostZar: d.settings.hourlyCostZar,
    },
    opportunities: d.opportunities.slice(0, 12).map(pick),
  };
}
