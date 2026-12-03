// Before-and-after results for each pilot, computed from the requests it touched.
const median = (xs) => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

export function pilotResults(pilots, records) {
  return pilots.map((p) => {
    const mine = records.filter((r) => r.pilot && r.pilot.pilotId === p.id);
    const approved = mine.filter((r) => r.pilot.status === 'approved');
    const rejected = mine.filter((r) => r.pilot.status === 'rejected');
    const decided = approved.length + rejected.length;
    const minsToSuggest = mine.map((r) => (new Date(r.pilot.suggestedAt) - new Date(r.pilot.createdAt)) / 6e4).filter((x) => x >= 0);
    const resolvedApproved = approved.filter((r) => r.cycleHours != null);
    return {
      id: p.id,
      label: p.label,
      status: p.status,
      startedAt: p.startedAt,
      suggestions: mine.length,
      approved: approved.length,
      rejected: rejected.length,
      pending: mine.length - decided,
      approvalRate: decided ? r1(approved.length / decided) : null,
      medianMinutesToSuggestion: r1(median(minsToSuggest)),
      before: p.baseline,
      after: {
        medianCycleHours: r1(median(resolvedApproved.map((r) => r.cycleHours))),
        avgTouches: approved.length ? r1(approved.reduce((s, r) => s + r.touches, 0) / approved.length) : null,
        reopenRate: approved.length ? r1(approved.filter((r) => r.reopened > 0).length / approved.length) : null,
      },
      rejectionNotes: rejected.map((r) => r.pilot.note).filter(Boolean).slice(-5),
      recentDecisions: [...approved, ...rejected]
        .sort((a, b) => new Date(b.pilot.decidedAt) - new Date(a.pilot.decidedAt)).slice(0, 10)
        .map((r) => ({ key: r.key, status: r.pilot.status, decidedAt: r.pilot.decidedAt, decidedBy: r.pilot.decidedBy, note: r.pilot.note || '' })),
    };
  });
}
