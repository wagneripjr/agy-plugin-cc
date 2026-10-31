export function pendingUsage() {
  return { state: 'pending', reason: null, turn: null, conversation: null };
}

export function isFigure(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((count) => Number.isSafeInteger(count) && count >= 0)
  );
}

export function addFigure(sum, figure) {
  const next = { ...sum };
  for (const [category, count] of Object.entries(figure)) next[category] = (next[category] ?? 0) + count;
  return next;
}

function resumed(job) {
  return job.argv.includes('--conversation');
}

export function terminalUsage(job, run) {
  if (!run.result) return job.usage;
  const printed = run.result.usage;
  if (!isFigure(printed)) return { state: 'unreported', reason: 'result-without-usage', turn: null, conversation: null };
  if (!resumed(job)) return { state: 'reported', reason: null, turn: { ...printed }, conversation: { ...printed } };
  if (!run.calls || run.callRejected) return { state: 'unreported', reason: 'turn-not-established', turn: null, conversation: { ...printed } };
  return { state: 'reported', reason: null, turn: { ...run.calls }, conversation: { ...printed } };
}

export function usageReport(job) {
  return {
    ...job.usage,
    conversationId: job.conversation?.id ?? null,
    model: job.engine.model ?? null,
    effort: job.settings.effort ?? null,
    effortConfirmed: false,
  };
}
