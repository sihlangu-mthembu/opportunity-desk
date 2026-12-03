import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toRecord, templateKeys } from '../src/engine/features.js';
import { cluster, tokens } from '../src/engine/cluster.js';
import { rank } from '../src/engine/score.js';

const raw = JSON.parse(readFileSync(new URL('./fixtures/issues.json', import.meta.url)));
const records = raw.map((i) => ({ ...toRecord(i, 'customfield_10010'), profile: i._profile }));
const clusters = cluster(records);
const ranked = rank(clusters, 14);
const byProfile = (p) => {
  // the cluster holding most of a profile's records
  let best = null;
  for (const c of clusters) {
    const n = c.records.filter((r) => r.profile === p).length;
    if (!best || n > best.n) best = { c, n };
  }
  return ranked.find((s) => s.id === best.c.id);
};

test('template keys are read from structured descriptions', () => {
  assert.deepEqual(templateKeys('System: Xero\nUsername: a.b\nfree text'), ['system', 'username']);
});

test('names and dates are not treated as topic words', () => {
  assert.deepEqual(tokens('Onboarding: Liam Dlamini starting 18 Dec 2026'), ['onboarding', 'starting']);
});

test('records carry touches, waits and resolution notes', () => {
  const r = records.find((x) => x.resolved);
  assert.ok(r.touches >= 2);
  assert.ok(r.resolutionText.length > 10);
});

test('clusters are mostly pure: each holds one kind of request', () => {
  let pure = 0;
  let total = 0;
  for (const c of clusters) {
    const counts = new Map();
    for (const r of c.records) counts.set(r.profile, (counts.get(r.profile) || 0) + 1);
    pure += Math.max(...counts.values());
    total += c.records.length;
  }
  assert.ok(pure / total >= 0.9, `purity ${pure / total}`);
});

test('HR questions split into leave balance, letters and payslips', () => {
  const ids = new Set(['hr-leave-balance', 'hr-letter', 'hr-payslip'].map((p) => byProfile(p).id));
  assert.equal(ids.size, 3);
});

test('password resets are a top automation candidate', () => {
  const pwd = byProfile('pwd');
  assert.equal(pwd.recommendation, 'automate');
  assert.ok(ranked.indexOf(pwd) <= 2, `rank ${ranked.indexOf(pwd)}`);
});

test('bank detail changes are flagged as hard to undo and not fully automated', () => {
  const bank = byProfile('hr-bank-change');
  assert.ok(bank.riskFlags.includes('hard to undo'), bank.riskFlags.join(','));
  assert.notEqual(bank.recommendation, 'automate');
});

test('messy work (broken assets, problems) scores low on feasibility', () => {
  assert.ok(byProfile('broken').feasibility < byProfile('pwd').feasibility);
  assert.ok(byProfile('problem').feasibility < 0.45);
});

test('value equals hours saved times hourly cost', () => {
  for (const s of ranked) assert.ok(Math.abs(s.valuePerMonth - s.hoursSavedPerMonth * 320) <= 320 * 0.1 + 1);
});

import { fit, closestFix } from '../src/engine/match.js';

test('a new password request matches the password pilot and gets a password fix', () => {
  const pwd = byProfile('pwd');
  const req = { project: 'ITS', requestType: 'Get IT help', summary: 'Locked out of Sage Payroll',
    description: 'System: Sage Payroll\nUsername: a.b\nLocation: Cape Town office\nError shown: Password expired\n' };
  assert.ok(fit(req, pwd.signature) >= 0.5, `fit ${fit(req, pwd.signature)}`);
  const fix = closestFix(req, pwd.library);
  assert.match(fix.resolution, /password|unlock/i);
  const access = byProfile('access');
  assert.ok(fit(req, access.signature) < fit(req, pwd.signature));
});

import { stage } from '../src/engine/features.js';

test('statuses map to stages', () => {
  assert.equal(stage('Waiting for support'), 'queue');
  assert.equal(stage('Waiting for customer'), 'requester');
  assert.equal(stage('Waiting for approval'), 'approval');
  assert.equal(stage('SME Support Required'), 'specialist');
  assert.equal(stage('In Progress'), 'working');
});

test('time in stages adds up to the time a resolved request was open', () => {
  const r = records.find((x) => x.resolved && x.reopened === 0 && x.statusChanges >= 3);
  const sum = Object.values(r.timeIn).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - r.cycleHours) < 0.05, `${sum} vs ${r.cycleHours}`);
});

test('password resets mostly wait in the queue, not being worked', () => {
  const pwd = byProfile('pwd');
  assert.equal(pwd.bottleneck, 'queue');
});

import { caseBody, caseNumbers } from '../src/engine/report.js';
import { plan, roadmapBody, registerBody } from '../src/engine/pages.js';

const d = { at: new Date().toISOString(), totals: { requests: records.length, days: 14 },
  settings: { minutesPerTouch: 6, hourlyCostZar: 320, effortRemoved: { automate: 0.8, assist: 0.5, improve: 0.2, human: 0 } },
  opportunities: ranked, pilots: [] };

test('business case shows where the time goes and payback', () => {
  const html = caseBody(byProfile('pwd'), d);
  assert.match(html, /Where the time goes/);
  assert.match(html, /Waiting in the queue/);
  assert.match(html, /payback/i);
  assert.ok(caseNumbers(byProfile("pwd")).paybackMonths < 3);
});

test('roadmap puts automate work in wave 1 and totals add up', () => {
  const p = plan(ranked);
  assert.ok(p.waves[0].items.every((o) => o.recommendation === 'automate'));
  const sum = p.waves.flatMap((w) => w.items).reduce((s, o) => s + o.valuePerMonth, 0);
  assert.equal(sum, p.totals.valuePerMonth);
  assert.match(roadmapBody(d), /Quick wins/);
});

test('governance register lists controls for money and personal data', () => {
  const html = registerBody(d);
  assert.match(html, /Change request/);
  assert.match(html, /call-back/);
  assert.match(html, /POPIA/);
});
