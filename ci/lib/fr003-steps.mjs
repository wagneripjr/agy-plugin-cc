//status: Approved
import { Given, InstrumentError, Then, When } from './feature-runner.mjs';

const DELEGATION = Object.freeze({
  'a task': { leg: 'task', background: false },
  'a review': { leg: 'review', background: false },
  'a background task': { leg: 'task', background: true },
});

const DELEGATED = Object.freeze({
  'a task in the foreground': { leg: 'task', background: false },
  'a review in the foreground': { leg: 'review', background: false },
  'a task in the background': { leg: 'task', background: true },
});

const UNREPORTED_BECAUSE = Object.freeze({
  'the engine was not started': 'engine-not-started',
  'the engine ran another model': 'model-mismatch',
  'it was cancelled before the result': 'cancelled-before-result',
  'it ended before the result': 'ended-before-result',
  'the result carried no usage': 'result-without-usage',
  'the turn was not established': 'turn-not-established',
  'it was recorded before usage was kept': 'recorded-before-usage',
});

const PREVIOUS_RELEASE_CLAUSE = ', under the previous released version of the plugin';

function lookup(table, phrase, what) {
  if (!Object.hasOwn(table, phrase)) throw new InstrumentError(`the vocabulary has no ${what} called "${phrase}"`);
  return table[phrase];
}

export const usageSteps = [
  Given(/^(a task|a review|a background task) "([^"]+)" ran (fresh in conversation "[^"]+"|as a follow-up on "[^"]+")(, under the previous released version of the plugin)?, whose engine (.+)$/,
    (dsl, delegation, alias, how, previous, scriptText) => dsl.ran(alias, {
      ...lookup(DELEGATION, delegation, 'delegation'),
      how,
      scriptText,
      release: previous === PREVIOUS_RELEASE_CLAUSE ? 'previous' : 'current',
    })),
  Given(/^a background task "([^"]+)" was started (fresh in conversation "[^"]+"|as a follow-up on "[^"]+"), whose engine (.+)$/,
    (dsl, alias, how, scriptText) => dsl.started(alias, { leg: 'task', how, scriptText })),
  Given(/^a task "([^"]+)" ran fresh on the installed engine, with the suite's Gemini model$/, (dsl, alias) => dsl.ranLive(alias, null)),
  Given(/^a task "([^"]+)" ran as a follow-up on "([^"]+)" on the installed engine, with the suite's Gemini model$/,
    (dsl, alias, earlier) => dsl.ranLive(alias, earlier)),
  Given(/^every job's prompt carries a marker of its own, which the engine quotes back$/, (dsl) => dsl.markPrompts()),
  Given(/^the engine of the next delegation runs in conversation "([^"]+)", and (.+)$/,
    (dsl, conversation, scriptText) => dsl.planNextDelegation(conversation, scriptText)),

  When(/^the usage of "([^"]+)" is read$/, (dsl, alias) => dsl.read(alias)),
  When(/^the usage of every job is read$/, (dsl) => dsl.readEvery()),
  When(/^the engine of "([^"]+)" is released and the job finishes$/, (dsl, alias) => dsl.releaseAndFinish(alias)),
  When(/^the engine of "([^"]+)" is released to its next hold$/, (dsl, alias) => dsl.releaseToNextHold(alias)),
  When(/^the stand-in engine is removed$/, (dsl) => dsl.removeEngine()),
  When(/^(.+) is delegated, once readable and once machine-readable$/, (dsl, delegation) =>
    dsl.delegateInBothForms(lookup(DELEGATED, delegation, 'delegation'))),

  Then(/^"([^"]+)" reads (succeeded|failed|cancelled)$/, (dsl, alias, state) => dsl.confirmJobReads(alias, state)),
  Then(/^the usage of "([^"]+)" reads reported, with no reason$/, (dsl, alias) => dsl.confirmUsageState(alias, 'reported', null)),
  Then(/^the usage of "([^"]+)" reads unreported because (.+)$/, (dsl, alias, phrase) =>
    dsl.confirmUsageState(alias, 'unreported', lookup(UNREPORTED_BECAUSE, phrase, 'reason'))),
  Then(/^the usage of "([^"]+)" reads pending, with no turn and no conversation figure$/, (dsl, alias) =>
    dsl.confirmUsageState(alias, 'pending', null)),
  Then(/^the turn of "([^"]+)" is (\(.+\))$/, (dsl, alias, figure) => dsl.confirmTurn(alias, figure)),
  Then(/^the turn of "([^"]+)" is absent$/, (dsl, alias) => dsl.confirmTurn(alias, null)),
  Then(/^the conversation figure of "([^"]+)" is (\(.+\))$/, (dsl, alias, figure) => dsl.confirmConversationFigure(alias, figure)),
  Then(/^the conversation figure of "([^"]+)" is absent$/, (dsl, alias) => dsl.confirmConversationFigure(alias, null)),
  Then(/^the conversation figure of every job is the usage its own engine reported$/, (dsl) => dsl.confirmEveryConversationFigureAsReported()),
  Then(/^the turns of every job sum, per category, to the conversation figure of "([^"]+)"$/, (dsl, alias) => dsl.confirmTurnsSumTo(alias)),
  Then(/^the turn of "([^"]+)" equals its conversation figure$/, (dsl, alias) => dsl.confirmTurnEqualsConversation(alias)),
  Then(/^neither the turn nor the conversation figure of "([^"]+)" has a (.+) category$/, (dsl, alias, word) => dsl.confirmCategoryAbsent(alias, word)),
  Then(/^the usage of "([^"]+)" names conversation "([^"]+)", model "([^"]+)" and effort "([^"]+)", the effort unconfirmed$/,
    (dsl, alias, conversationId, model, effort) => dsl.confirmContext(alias, { conversationId, model, effort })),
  Then(/^the usage of "([^"]+)" names no conversation and no model, and effort "([^"]+)", the effort unconfirmed$/,
    (dsl, alias, effort) => dsl.confirmContext(alias, { conversationId: null, model: null, effort })),
  Then(/^the usage of "([^"]+)" holds no zero$/, (dsl, alias) => dsl.confirmNoZero(alias)),
  Then(/^the usage of "([^"]+)" holds no figure beyond its turn and its conversation figure$/, (dsl, alias) => dsl.confirmOnlyReportedFigures(alias)),
  Then(/^the readable result of "([^"]+)" prints each category of its turn with its count$/, (dsl, alias) => dsl.confirmReadablePrintsTurn(alias)),
  Then(/^the readable result of "([^"]+)" prints unreported and its reason$/, (dsl, alias) => dsl.confirmReadablePrintsState(alias, 'unreported')),
  Then(/^the readable result of "([^"]+)" prints pending$/, (dsl, alias) => dsl.confirmReadablePrintsState(alias, 'pending')),
  Then(/^the readable result of "([^"]+)" prints no number that its usage or its record does not hold$/, (dsl, alias) => dsl.confirmReadableNumbersHeld(alias)),
  Then(/^the usage of "([^"]+)" equals the usage of "([^"]+)", field for field$/, (dsl, alias, other) => dsl.confirmSameUsage(alias, other)),
  Then(/^the job store is byte for byte as it was before the reading$/, (dsl) => dsl.confirmStoreUnchangedByReading()),
  Then(/^no usage field of "([^"]+)" carries its prompt's marker$/, (dsl, alias) => dsl.confirmMarkerAbsent(alias)),
  Then(/^each delegation's report names the id of the job it created$/, (dsl) => dsl.confirmReportsNameJobs()),
  Then(/^each job reads (succeeded|failed|cancelled)$/, (dsl, state) => dsl.confirmEachJobReads(state)),
  Then(/^each job's result, read by that id, carries the job's usage with conversation "([^"]+)"$/, (dsl, conversation) =>
    dsl.confirmResultsCarryUsage(conversation)),
];
