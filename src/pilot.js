// Shadow-mode pilots: when a new request matches a kind of work under pilot,
// the app suggests the fix that worked on the most similar past request.
// Nothing reaches the requester until a person approves it in the issue panel.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { fit, closestFix } from './engine/match.js';
import { requestTypeFieldId } from './jira.js';

export const PROP = 'opportunity-desk';

export async function listPilots() {
  const ids = (await kvs.get('pilots')) || [];
  const out = [];
  for (const id of ids) {
    const p = await kvs.get(`pilot:${id}`);
    if (p) out.push(p);
  }
  return out;
}

export async function startPilot(o) {
  const library = (await kvs.get(`library:${o.id}`)) || [];
  if (!library.length) throw new Error('This kind of work has no resolved requests to learn fixes from yet.');
  const pilot = {
    id: o.id,
    label: o.label,
    recommendation: o.recommendation,
    signature: o.signature,
    library,
    startedAt: new Date().toISOString(),
    status: 'running',
    baseline: { medianCycleHours: o.medianCycleHours, avgTouches: o.avgTouches, reopenRate: o.reopenRate, perMonth: o.perMonth },
  };
  await kvs.set(`pilot:${o.id}`, pilot);
  const ids = new Set((await kvs.get('pilots')) || []);
  ids.add(o.id);
  await kvs.set('pilots', [...ids]);
  return { id: pilot.id, label: pilot.label, startedAt: pilot.startedAt, examples: library.length };
}

export async function stopPilot(id) {
  const p = await kvs.get(`pilot:${id}`);
  if (!p) return null;
  p.status = 'stopped';
  p.stoppedAt = new Date().toISOString();
  await kvs.set(`pilot:${id}`, p);
  return p;
}

async function readIssue(key) {
  const rtField = await requestTypeFieldId();
  const fields = ['summary', 'description', 'project', 'created'].concat(rtField ? [rtField] : []).join(',');
  const res = await api.asApp().requestJira(route`/rest/api/2/issue/${key}?fields=${fields}`);
  if (!res.ok) return null;
  const issue = await res.json();
  const f = issue.fields;
  const rt = rtField && f[rtField] && f[rtField].requestType;
  return {
    key: issue.key,
    project: f.project.key,
    requestType: rt ? rt.name : '',
    summary: f.summary || '',
    description: typeof f.description === 'string' ? f.description : '',
    created: f.created,
  };
}

async function setProperty(key, value) {
  await api.asApp().requestJira(route`/rest/api/3/issue/${key}/properties/${PROP}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
  });
}

export async function getProperty(key) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/properties/${PROP}`);
  if (!res.ok) return null;
  return (await res.json()).value;
}

async function comment(key, text, internal) {
  const body = {
    body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
  };
  if (internal) body.properties = [{ key: 'sd.public.comment', value: { internal: true } }];
  return api.asApp().requestJira(route`/rest/api/3/issue/${key}/comment`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body),
  });
}

/** Trigger handler: a request was created. */
export async function onIssueCreated(event) {
  const key = event && event.issue && event.issue.key;
  if (!key) return;
  const pilots = (await listPilots()).filter((p) => p.status === 'running');
  if (!pilots.length) return;
  // Some request forms have no description field and the text is added straight after
  // creation, so give the request a moment to settle before reading it.
  await new Promise((r) => setTimeout(r, 5000));
  const req = await readIssue(key);
  if (!req) return;
  let best = null;
  for (const p of pilots) {
    const f = fit(req, p.signature);
    if (f >= 0.5 && (!best || f > best.fit)) best = { pilot: p, fit: f };
  }
  if (!best) return;
  const fix = closestFix(req, best.pilot.library);
  if (!fix) return;
  const prop = {
    pilotId: best.pilot.id,
    label: best.pilot.label,
    suggestion: fix.resolution,
    similarKey: fix.key,
    similarity: fix.similarity,
    fit: Math.round(best.fit * 100) / 100,
    createdAt: req.created,
    suggestedAt: new Date().toISOString(),
    status: 'pending',
  };
  await setProperty(key, prop);
  await comment(key, `Opportunity Desk (shadow mode) suggests this fix, based on ${fix.key}: "${fix.resolution}" `
    + 'Approve or reject it in the Opportunity Desk panel. Nothing has been sent to the requester.', true);
  console.log(`pilot ${best.pilot.id}: suggestion on ${key} (fit ${prop.fit}, similarity ${fix.similarity})`);
}

/** A person approves or rejects a suggestion from the issue panel. */
export async function decide(key, { decision, note, send, accountId }) {
  const prop = await getProperty(key);
  if (!prop || prop.status !== 'pending') return prop;
  prop.status = decision === 'approve' ? 'approved' : 'rejected';
  prop.decidedAt = new Date().toISOString();
  prop.decidedBy = accountId || 'unknown';
  if (note) prop.note = String(note).slice(0, 500);
  if (decision === 'approve' && send) {
    await comment(key, prop.suggestion, false);
    prop.sent = true;
  }
  await setProperty(key, prop);
  return prop;
}
