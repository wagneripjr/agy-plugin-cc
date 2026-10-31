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

const ENDED_BEFORE_RESULT = {
  'cancel-requested': 'cancelled-before-result',
  'model-mismatch': 'model-mismatch',
  'engine-could-not-start': 'engine-not-started',
  'session-value-in-path-or-home': 'engine-not-started',
  'no-conversation-to-continue': 'engine-not-started',
};

function unreported(reason, conversation = null) {
  return { state: 'unreported', reason, turn: null, conversation };
}

function resumed(job) {
  return job.argv.includes('--conversation');
}

export function terminalUsage(job, run) {
  if (!run.result) return unreported(ENDED_BEFORE_RESULT[job.reason?.code] ?? 'ended-before-result');
  const printed = run.result.usage;
  if (!isFigure(printed)) return unreported('result-without-usage');
  if (!resumed(job)) return { state: 'reported', reason: null, turn: { ...printed }, conversation: { ...printed } };
  if (!run.calls || run.callRejected) return unreported('turn-not-established', { ...printed });
  return { state: 'reported', reason: null, turn: { ...run.calls }, conversation: { ...printed } };
}

export function usageReport(job) {
  return {
    ...(job.usage ?? unreported('recorded-before-usage')),
    conversationId: job.conversation?.id ?? null,
    model: job.engine.model ?? null,
    effort: job.settings.effort ?? null,
    effortConfirmed: false,
  };
}
