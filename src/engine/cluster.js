// Groups requests into "kinds of work". Within each request type, requests are
// grouped by what their summaries say and by the structure of the form they
// came through, so "Questions for HR" splits into leave balances, letters and
// payslip queries.

const STOP = new Set(('a an the to for of on in at my me i we our is are be can cant can\'t please need needed ' +
  'with from and or not no new request requests re fw hi hello help issue problem do does have has get ' +
  'it its this that there what how many which who when will would should could dear thanks thank you ' +
  "don't didn't won't isn't doesn't can't out set up").split(' '));
const MONTHS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*$/;

/** Lowercase content words; drops names and other capitalised words after the first. */
export function tokens(summary) {
  const words = summary.replace(/[^A-Za-z0-9' -]/g, ' ').split(/[\s-]+/).filter(Boolean);
  const out = [];
  words.forEach((w, i) => {
    if (i > 0 && /^[A-Z][a-z]/.test(w)) return; // proper nouns: people, places, products
    const t = w.toLowerCase();
    if (t.length < 3 || STOP.has(t) || /\d/.test(t) || MONTHS.test(t)) return;
    out.push(t.replace(/'s$/, ''));
  });
  return out;
}

function vector(rec, df, n) {
  const v = new Map();
  for (const t of new Set(tokens(rec.summary))) {
    if ((df.get(t) || 0) < 2) continue;
    v.set(`w:${t}`, Math.log(1 + n / df.get(t)));
  }
  // The form's field labels are a strong signal of the same kind of request.
  const sig = rec.templateKeys.slice().sort().join('|');
  if (rec.templateKeys.length >= 2) v.set(`f:${sig}`, 2.5);
  return v;
}

function cosine(a, b) {
  let dot = 0;
  for (const [k, x] of a) if (b.has(k)) dot += x * b.get(k);
  const na = Math.sqrt([...a.values()].reduce((s, x) => s + x * x, 0));
  const nb = Math.sqrt([...b.values()].reduce((s, x) => s + x * x, 0));
  return na && nb ? dot / (na * nb) : 0;
}

function addTo(centroid, v, count) {
  for (const [k, x] of v) centroid.set(k, ((centroid.get(k) || 0) * count + x) / (count + 1));
  for (const k of centroid.keys()) if (!v.has(k)) centroid.set(k, (centroid.get(k) * count) / (count + 1));
}

/**
 * Cluster records. Returns [{ id, requestType, label, records }].
 * Deterministic: records are processed oldest first.
 */
export function cluster(records, { threshold = 0.3, minSize = 3 } = {}) {
  const byType = new Map();
  for (const r of records) {
    const k = `${r.project}::${r.requestType}`;
    if (!byType.has(k)) byType.set(k, []);
    byType.get(k).push(r);
  }
  const clusters = [];
  for (const [k, recs] of byType) {
    recs.sort((a, b) => new Date(a.created) - new Date(b.created));
    const df = new Map();
    for (const r of recs) for (const t of new Set(tokens(r.summary))) df.set(t, (df.get(t) || 0) + 1);
    const groups = [];
    for (const r of recs) {
      const v = vector(r, df, recs.length);
      let best = null;
      let bestSim = threshold;
      for (const g of groups) {
        const s = cosine(v, g.centroid);
        if (s >= bestSim) { best = g; bestSim = s; }
      }
      if (best) { addTo(best.centroid, v, best.records.length); best.records.push(r); }
      else groups.push({ centroid: new Map(v), records: [r] });
    }
    // Fold groups too small to matter into an "other" bucket for that request type.
    // A sub-group must be a meaningful share of its request type to stand alone.
    const floor = Math.max(minSize, Math.ceil(0.15 * recs.length));
    // Free-text requests only split off when they are a large share; otherwise one
    // vague summary word ("keyboard", "monitor") would create a fake kind of work.
    const templated = (g) => g.records.filter((r) => r.templateKeys.length >= 2).length >= g.records.length / 2;
    const keep = (g) => g.records.length >= floor && (templated(g) || g.records.length >= 0.35 * recs.length);
    const big = groups.filter(keep);
    const small = groups.filter((g) => !keep(g)).flatMap((g) => g.records);
    if (small.length) big.push({ centroid: new Map(), records: small, other: big.length > 0 });
    const [project, requestType] = k.split('::');
    big.forEach((g) => {
      const name = g.other ? `${requestType}: other requests` : (big.length === 1 && !g.centroid.size ? requestType : label(g.records, requestType));
      clusters.push({
        // Stable id from the project and the name, so pilots stay attached across runs.
        id: `${project}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        project,
        requestType,
        label: name,
        records: g.records,
      });
    });
  }
  return clusters;
}

/** Name a cluster after its most common content words, e.g. "Questions for HR: leave balance". */
export function label(records, requestType) {
  const count = new Map();
  for (const r of records) for (const t of new Set(tokens(r.summary))) count.set(t, (count.get(t) || 0) + 1);
  const top = [...count.entries()]
    .filter(([, c]) => c >= Math.max(2, records.length * 0.25))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([t]) => t);
  return top.length ? `${requestType}: ${top.join(', ')}` : requestType;
}
