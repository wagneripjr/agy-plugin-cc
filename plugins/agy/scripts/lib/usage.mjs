export function pendingUsage() {
  return { state: 'pending', reason: null, turn: null, conversation: null };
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
