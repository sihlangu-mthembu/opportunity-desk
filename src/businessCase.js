// Writes a business case for one kind of work as a Confluence page.
// Code fills in every number; the optional executive summary is the only text
// that may come from the Rovo agent, and it is labelled as such.
import api, { route } from '@forge/api';

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rand = (n) => `R ${Math.round(n).toLocaleString('en-ZA')}`;
const pct = (x) => `${Math.round(x * 100)}%`;
const hrs = (x) => (x == null ? 'not enough resolved requests yet' : x < 1 ? `${Math.round(x * 60)} minutes` : x < 48 ? `${x} hours` : `${Math.round(x / 24)} days`);

export const BUILD = {
  buildDays: { automate: 8, assist: 12, improve: 3, human: 0 },
  dayRateZar: 6500,
};

const DESIGN = {
  automate: 'An agent handles the request end to end: it reads the form, checks it against policy, applies the standard fix and replies to the requester. It hands over to a person when any check fails.',
  assist: 'An AI agent drafts the response and the action, and a person approves before anything is sent or changed. The agent never acts on its own.',
  improve: 'Before automating, fix the request form so the information needed arrives the first time. Most of the effort today is spent asking for missing details.',
  human: 'Keep this with people. The work varies too much, or needs specialist judgement, for automation to pay off yet.',
};

const CONTROLS = {
  'personal data': 'Personal information (POPIA): the agent reads only the fields it needs, nothing is sent outside the company\'s Atlassian site, and every access is logged on the ticket.',
  money: 'Money: any change to pay or payments needs a second person to approve.',
  'hard to undo': 'Hard to undo: verify the requester through a call-back to the number on file before any change, and keep a person as the final approver.',
  'access rights': 'Access rights: the agent checks the manager\'s approval and the access level against policy; admin access always goes to a person.',
};

export function caseNumbers(o) {
  const cost = BUILD.buildDays[o.recommendation] * BUILD.dayRateZar;
  return {
    buildCost: cost,
    paybackMonths: o.valuePerMonth > 0 ? Math.round((cost / o.valuePerMonth) * 10) / 10 : null,
    yearOneNet: Math.round(o.valuePerMonth * 12 - cost),
  };
}

/** Confluence storage-format body. */
export function caseBody(o, d, executiveSummary) {
  const n = caseNumbers(o);
  const s = d.settings;
  const rec = { automate: 'Automate', assist: 'AI drafts, a person approves', improve: 'Fix the form first', human: 'Keep with people' }[o.recommendation];
  const summary = executiveSummary
    ? `<p>${esc(executiveSummary)}</p><p><em>Summary drafted by the Opportunity Analyst agent. All figures below are computed from Jira data.</em></p>`
    : `<p>${esc(o.label)} takes about ${o.hoursPerMonth} hours of handling a month across ${o.perMonth} requests. ` +
      `We recommend: ${esc(rec.toLowerCase())}. That saves about ${o.hoursSavedPerMonth} hours a month, worth ${rand(o.valuePerMonth)}, ` +
      (n.paybackMonths != null ? `and pays back its ${rand(n.buildCost)} build cost in about ${n.paybackMonths} months.` : 'with no build needed.') + '</p>';
  const row = (a, b) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`;
  const controls = o.riskFlags.length ? o.riskFlags.map((f) => `<li>${esc(CONTROLS[f] || f)}</li>`).join('') : '<li>No sensitive data found in these requests. Standard logging applies.</li>';
  const examples = o.examples.map((e) => `<li>${esc(e.key)}: ${esc(e.summary)}</li>`).join('');
  return `
<ac:structured-macro ac:name="info"><ac:parameter ac:name="title">Recommendation: ${esc(rec)}</ac:parameter><ac:rich-text-body>
<p><strong>${rand(o.valuePerMonth)} a month</strong> of handling time saved (${o.hoursSavedPerMonth} hours). Build cost ${rand(n.buildCost)}${n.paybackMonths != null ? `, payback in ${n.paybackMonths} months, first-year net ${rand(n.yearOneNet)}` : ''}.</p>
</ac:rich-text-body></ac:structured-macro>
<h2>Summary</h2>${summary}
<h2>How this work runs today</h2>
<table><tbody>
${row('Requests a month', o.perMonth)}
${row('Touches per request', o.avgTouches)}
${row('Handling hours a month', o.hoursPerMonth)}
${row('Median time to resolve', hrs(o.medianCycleHours))}
${row('Slowest 10% take', hrs(o.p90CycleHours))}
${row('Came through a structured form', pct(o.templatedShare))}
${row('Resolved the same way', pct(o.resolutionConsistency))}
${row('Escalated to second line', pct(o.escalationRate))}
${row('Requester asked for more information', pct(o.waitRate))}
${row('Reopened after resolution', pct(o.reopenRate))}
</tbody></table>
<h2>What we propose</h2><p>${esc(DESIGN[o.recommendation])}</p>
${o.topResolution ? `<p>The most common fix today: <em>"${esc(o.topResolution)}"</em></p>` : ''}
<h2>Value and assumptions</h2>
<table><tbody>
${row('Handling time per touch', `${s.minutesPerTouch} minutes`)}
${row('Cost of a service-desk hour', rand(s.hourlyCostZar))}
${row('Share of effort removed', pct(s.effortRemoved[o.recommendation]))}
${row('Hours saved a month', o.hoursSavedPerMonth)}
${row('Value a month', rand(o.valuePerMonth))}
${row('Build effort', `${BUILD.buildDays[o.recommendation]} days at ${rand(BUILD.dayRateZar)} a day`)}
${row('Payback', n.paybackMonths != null ? `${n.paybackMonths} months` : 'not applicable')}
</tbody></table>
<h2>Risks and controls</h2><ul>${controls}</ul>
<h2>How we will measure it</h2><ul>
<li>Share of suggestions approved without changes (target: 80% or more before going live)</li>
<li>Median time to resolve, against today's ${esc(hrs(o.medianCycleHours))}</li>
<li>Touches per request, against today's ${o.avgTouches}</li>
<li>Reopen rate, which must not rise above today's ${pct(o.reopenRate)}</li></ul>
<h2>Pilot plan</h2><ol>
<li>Two weeks in shadow mode: the agent suggests a fix on each new request, and agents approve or reject it in Jira. Nothing reaches the requester automatically.</li>
<li>Review: go live only if the approval and reopen targets are met.</li>
<li>Go live with a person approving each reply, then remove that step for the lowest-risk requests once results hold for a month.</li></ol>
<h2>Evidence</h2><p>${o.volume} requests over the last ${d.totals.days} days, analysed ${esc(new Date(d.at).toUTCString())}. Recent examples:</p><ul>${examples}</ul>
<p><em>Generated by Opportunity Desk. Every figure on this page was computed from Jira data. Change the assumptions in the app and regenerate to update it.</em></p>`;
}

async function findSpaceId(keys) {
  for (const key of keys) {
    const res = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?keys=${key}`);
    if (res.ok) {
      const body = await res.json();
      if (body.results && body.results.length) return { id: body.results[0].id, key };
    }
  }
  return null;
}

/** Create (or create a new version of) the business case page. Returns { url, title }. */
export async function writeCase(o, d, executiveSummary) {
  const space = await findSpaceId([o.project, 'ITO', 'ITS', 'HR']);
  if (!space) throw new Error('No Confluence space found to write the business case in.');
  const title = `Business case: ${o.label} (${new Date().toISOString().slice(0, 10)} ${new Date().toISOString().slice(11, 16)})`;
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ spaceId: space.id, status: 'current', title,
      body: { representation: 'storage', value: caseBody(o, d, executiveSummary) } }),
  });
  if (!res.ok) throw new Error(`Confluence page create failed: ${res.status} ${await res.text()}`);
  const page = await res.json();
  const base = page._links && page._links.base ? page._links.base : '';
  return { title, url: `${base}${page._links.webui}`, space: space.key };
}
