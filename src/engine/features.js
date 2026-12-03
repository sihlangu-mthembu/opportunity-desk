// Turns raw Jira issues (with changelog and comments) into one flat record per
// request. Everything downstream works on these records, so this is the only
// file that knows the shape of Jira's API responses.

const WAITING = /(waiting for customer|pending)/i;
const ESCALATED = /(escalat|sme support|second line|support required)/i;

/** Which stage a status belongs to, for the "where the time goes" view. */
export function stage(statusName) {
  const s = (statusName || '').toLowerCase();
  if (/approval/.test(s)) return 'approval';
  if (/(waiting for customer|pending|awaiting customer|customer)/.test(s)) return 'requester';
  if (/(escalat|sme|second line|support required|specialist|third party|vendor)/.test(s)) return 'specialist';
  if (/(progress|working|implement|review|investigat)/.test(s)) return 'working';
  if (/(done|resolved|closed|complete|cancel|declin)/.test(s)) return 'done';
  return 'queue'; // open, to do, waiting for support, new
}

export const STAGES = ['queue', 'working', 'requester', 'approval', 'specialist'];

/** Hours between two ISO timestamps. */
export function hoursBetween(a, b) {
  return (new Date(b) - new Date(a)) / 36e5;
}

/** Count "Label: value" lines, the sign of a request raised through a structured form. */
export function templateKeys(text) {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Za-z][A-Za-z /()-]{1,40}):\s*\S/))
    .filter(Boolean)
    .map((m) => m[1].trim().toLowerCase());
}

/**
 * Build one record per issue.
 * @param {object} issue  Jira issue from /rest/api/2/search/jql with expand=changelog
 * @param {string} requestTypeField  id of the JSM "Request Type" field, if any
 */
export function toRecord(issue, requestTypeField) {
  const f = issue.fields || {};
  const histories = (issue.changelog && issue.changelog.histories) || [];
  const statusChanges = [];
  let assigneeChanges = 0;
  for (const h of histories) {
    for (const item of h.items || []) {
      if (item.field === 'status') statusChanges.push({ at: h.created, from: item.fromString || '', to: item.toString || '' });
      if (item.field === 'assignee') assigneeChanges += 1;
    }
  }
  statusChanges.sort((a, b) => new Date(a.at) - new Date(b.at));
  const doneNames = /(done|resolved|closed|complete|cancel)/i;
  const comments = ((f.comment && f.comment.comments) || []).map((c) => ({
    at: c.created,
    body: typeof c.body === 'string' ? c.body : '',
    public: c.jsdPublic !== false,
  }));
  let reopened = 0;
  for (let i = 1; i < statusChanges.length; i += 1) {
    if (doneNames.test(statusChanges[i].from) && !doneNames.test(statusChanges[i].to)) reopened += 1;
  }
  const rt = requestTypeField && f[requestTypeField] && f[requestTypeField].requestType;
  // Time spent in each stage, from creation to resolution (or to now if still open).
  const timeIn = Object.fromEntries(STAGES.map((k) => [k, 0]));
  {
    let cur = statusChanges.length ? statusChanges[0].from : (f.status ? f.status.name : '');
    let since = f.created;
    const end = f.resolutiondate || null;
    for (const c of statusChanges) {
      const st = stage(cur);
      if (st !== 'done') timeIn[st] += Math.max(0, hoursBetween(since, c.at));
      cur = c.to;
      since = c.at;
    }
    const st = stage(cur);
    if (st !== 'done') timeIn[st] += Math.max(0, hoursBetween(since, end || new Date().toISOString()));
    for (const k of STAGES) timeIn[k] = Math.round(timeIn[k] * 100) / 100;
  }
  // Some workflows close a request without setting a resolution date; use the
  // moment it last entered a done status instead.
  const isDone = f.status && f.status.statusCategory && f.status.statusCategory.key === 'done';
  const lastDone = [...statusChanges].reverse().find((c) => doneNames.test(c.to));
  const resolved = f.resolutiondate || (isDone && lastDone ? lastDone.at : null);
  // The resolution note is the last public comment before the ticket was resolved.
  const before = comments.filter((c) => c.public && (!resolved || new Date(c.at).getTime() <= new Date(resolved).getTime() + 6e4));
  const resolutionText = before.length ? before[before.length - 1].body : '';
  return {
    key: issue.key,
    project: f.project ? f.project.key : '',
    requestType: rt ? rt.name : (f.issuetype ? f.issuetype.name : 'Other'),
    summary: f.summary || '',
    description: typeof f.description === 'string' ? f.description : '',
    created: f.created,
    resolved,
    cancelled: /cancel|declin|reject/i.test((f.resolution && f.resolution.name) || '') ||
      /cancel/i.test((f.status && f.status.name) || ''),
    status: f.status ? f.status.name : '',
    statusCategory: f.status && f.status.statusCategory ? f.status.statusCategory.key : '',
    cycleHours: resolved ? hoursBetween(f.created, resolved) : null,
    statusChanges: statusChanges.length,
    waits: statusChanges.filter((s) => WAITING.test(s.to)).length,
    escalated: statusChanges.some((s) => ESCALATED.test(s.to)) ||
      comments.some((c) => !c.public && /escalat/i.test(c.body)),
    reopened,
    assigneeChanges,
    internalComments: comments.filter((c) => !c.public).length,
    publicComments: comments.filter((c) => c.public).length,
    // A touch is any moment a person had to act on the request.
    touches: statusChanges.length + comments.length,
    templateKeys: templateKeys(f.description),
    resolutionText,
    timeIn,
    pilot: (issue.properties && issue.properties['opportunity-desk']) || null,
  };
}
