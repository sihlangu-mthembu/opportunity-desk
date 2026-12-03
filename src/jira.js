// Reads service-desk history from Jira. Runs inside Forge, as the app.
import api, { route } from '@forge/api';

const FIELDS = ['summary', 'description', 'created', 'resolutiondate', 'resolution', 'status', 'issuetype',
  'project', 'comment'];

/** Find the Jira Service Management "Request Type" field id on this site. */
export async function requestTypeFieldId() {
  const res = await api.asApp().requestJira(route`/rest/api/2/field`);
  if (!res.ok) return null;
  const fields = await res.json();
  const f = fields.find((x) => x.schema && x.schema.custom === 'com.atlassian.servicedesk:vp-origin');
  return f ? f.id : null;
}

/**
 * Fetch issues created in the last `days` days in `projects`, with changelog and comments.
 * Stops at `limit` issues so a single analysis stays inside Forge's time limit.
 */
export async function fetchIssues({ projects, days, limit = 1500 }) {
  const rtField = await requestTypeFieldId();
  const fields = rtField ? [...FIELDS, rtField] : FIELDS;
  const keys = projects.map((p) => `"${p.replace(/"/g, '')}"`).join(',');
  const jql = `project in (${keys}) AND created >= -${Number(days)}d ORDER BY created ASC`;
  const issues = [];
  let nextPageToken;
  do {
    const body = { jql, fields, expand: 'changelog', maxResults: 100, properties: ['opportunity-desk'] };
    if (nextPageToken) body.nextPageToken = nextPageToken;
    const res = await api.asApp().requestJira(route`/rest/api/2/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Jira search failed: ${res.status} ${await res.text()}`);
    const page = await res.json();
    issues.push(...(page.issues || []));
    nextPageToken = page.nextPageToken;
  } while (nextPageToken && issues.length < limit);
  return { issues, rtField };
}

/** Service-desk projects on the site, for the settings picker. */
export async function serviceDeskProjects() {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/search?typeKey=service_desk&maxResults=50`);
  if (!res.ok) return [];
  const page = await res.json();
  return (page.values || []).map((p) => ({ key: p.key, name: p.name }));
}
