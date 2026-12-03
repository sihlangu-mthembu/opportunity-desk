// Writes business cases and other pages to Confluence.
import api, { route } from '@forge/api';
import { caseBody } from './engine/report.js';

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

const stamp = () => `${new Date().toISOString().slice(0, 10)} ${new Date().toISOString().slice(11, 16)}`;

/** Create a Confluence page in the first space found. Returns { url, title, space }. */
export async function createPage(spaceKeys, title, value) {
  const space = await findSpaceId(spaceKeys);
  if (!space) throw new Error('No Confluence space found to write the page in.');
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ spaceId: space.id, status: 'current', title, body: { representation: 'storage', value } }),
  });
  if (!res.ok) throw new Error(`Confluence page create failed: ${res.status} ${await res.text()}`);
  const page = await res.json();
  const base = page._links && page._links.base ? page._links.base : '';
  return { title, url: `${base}${page._links.webui}`, space: space.key };
}

/** Write the business case page for one kind of work. */
export async function writeCase(o, d, executiveSummary) {
  return createPage([o.project, 'ITO', 'ITS', 'HR'], `Business case: ${o.label} (${stamp()})`, caseBody(o, d, executiveSummary));
}
