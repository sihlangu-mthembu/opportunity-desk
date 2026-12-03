// Matching a new request to a running pilot, and finding the closest past fix.
import { tokens } from './cluster.js';
import { templateKeys } from './features.js';

const jaccard = (a, b) => {
  const A = new Set(a);
  const B = new Set(b);
  let i = 0;
  for (const x of A) if (B.has(x)) i += 1;
  const u = A.size + B.size - i;
  return u ? i / u : 0;
};

/** How well a new request fits a pilot's kind of work (0..1). */
export function fit(request, signature) {
  if (request.project !== signature.project || request.requestType !== signature.requestType) return 0;
  const words = tokens(request.summary);
  const wordFit = signature.words.length ? words.filter((w) => signature.words.includes(w)).length / Math.min(3, signature.words.length) : 0;
  const keys = templateKeys(request.description);
  const keyFit = signature.templateKeys.length ? jaccard(keys, signature.templateKeys) : 0;
  return Math.min(1, 0.5 * Math.min(1, wordFit) + 0.5 * keyFit + (signature.words.length ? 0 : 0.3));
}

/** The past resolution most similar to this request, with the ticket it came from. */
export function closestFix(request, library) {
  const words = tokens(`${request.summary} ${request.description}`);
  let best = null;
  for (const item of library) {
    const s = jaccard(words, item.words);
    if (!best || s > best.similarity) best = { ...item, similarity: s };
  }
  return best && best.resolution ? { key: best.key, resolution: best.resolution, similarity: Math.round(best.similarity * 100) / 100 } : null;
}
