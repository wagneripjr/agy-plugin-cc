//status: Approved
import { Given, InstrumentError, Then, When } from './feature-runner.mjs';
import { parseBound, parseOutput } from './fr004-dsl.mjs';

const LEG = Object.freeze({ 'a task': 'task', 'a review': 'review' });

const FORM = Object.freeze({ readable: 'readable', 'machine-readable': 'machine-readable' });

const USAGE_REQUEST = Object.freeze({
  'a task with a maximum wait of 2000 ms in the background': 'task-max-wait-background',
  'a review with a maximum wait of 2000 ms in the background': 'review-max-wait-background',
  'a status of "J0" with a timeout of 1500 ms but no wait': 'status-timeout-without-wait',
  'a waiting status with no job id': 'status-wait-without-id',
  'a task with a maximum wait given twice': 'task-max-wait-twice',
  'a waiting status of "J0" with a timeout given twice': 'status-timeout-twice',
  'a waiting status of "J0" with the wait given twice': 'status-wait-twice',
  'a waiting status of "J0" with the machine-readable form given twice': 'status-json-twice',
  'a task with the wait given twice': 'task-wait-twice',
  'a task with the machine-readable form given twice': 'task-json-twice',
});

const BOUND_REQUEST = Object.freeze({
  'a task with the maximum wait': 'task-max-wait-value',
  'a waiting status of "J0" with the timeout': 'status-timeout-value',
});

function lookup(table, phrase, what) {
  if (!Object.hasOwn(table, phrase)) throw new InstrumentError(`the vocabulary has no ${what} called "${phrase}"`);
  return table[phrase];
}

function conversationOf(clause) {
  return clause ? clause.match(/^ in conversation "([^"]+)"$/)[1] : undefined;
}

export const boundedWaitSteps = [
  Given(/^(a task|a review) "([^"]+)" was handed back still running by a maximum wait of (\d+) ms( in conversation "[^"]+")?, whose engine (.+)$/,
    (dsl, leg, alias, bound, conversation, scriptText) => dsl.handedBack(alias, {
      leg: lookup(LEG, leg, 'leg'),
      maxWaitMs: parseBound(bound),
      conversation: conversationOf(conversation),
      scriptText,
    })),
  Given(/^(a task|a review) "([^"]+)" ran in the foreground( in conversation "[^"]+")?, whose engine (.+)$/,
    (dsl, leg, alias, conversation, scriptText) => dsl.ranInForeground(alias, {
      leg: lookup(LEG, leg, 'leg'),
      conversation: conversationOf(conversation),
      scriptText,
    })),
  Given(/^a background task "([^"]+)" was started( machine-readable)?, whose engine (.+)$/,
    (dsl, alias, machine, scriptText) => dsl.startedInBackground(alias, { form: machine ? 'machine-readable' : 'readable', scriptText })),
  Given(/^a background task "([^"]+)" ran, whose engine (.+)$/, (dsl, alias, scriptText) => dsl.ranInBackground(alias, scriptText)),

  When(/^(a task|a review) "([^"]+)" is delegated in the foreground with a maximum wait of (\d+) ms, whose engine (.+)$/,
    (dsl, leg, alias, bound, scriptText) => dsl.delegateForeground(alias, {
      leg: lookup(LEG, leg, 'leg'),
      maxWaitMs: parseBound(bound),
      form: 'readable',
      scriptText,
    })),
  When(/^(a task|a review) "([^"]+)" is delegated machine-readable in the foreground with a maximum wait of (\d+) ms, whose engine (.+)$/,
    (dsl, leg, alias, bound, scriptText) => dsl.delegateForeground(alias, {
      leg: lookup(LEG, leg, 'leg'),
      maxWaitMs: parseBound(bound),
      form: 'machine-readable',
      scriptText,
    })),
  When(/^(a task|a review) "([^"]+)" is delegated in the foreground under the default bound, once readable and once machine-readable, by this plugin and under 0\.3\.1, whose engine (.+)$/,
    (dsl, leg, alias, scriptText) => dsl.delegateUnderBothReleases(alias, { leg: lookup(LEG, leg, 'leg'), scriptText })),
  When(/^a task "([^"]+)" is delegated as a follow-up on "([^"]+)" in the foreground under the default bound, once readable and once machine-readable, by this plugin and under 0\.3\.1, whose engine (.+)$/,
    (dsl, alias, earlier, scriptText) => dsl.delegateUnderBothReleases(alias, { leg: 'task', scriptText, resumeAlias: earlier })),
  When(/^the engine of "([^"]+)" is released$/, (dsl, alias) => dsl.release(alias)),
  When(/^the engine of "([^"]+)" is released and the job finishes$/, (dsl, alias) => dsl.releaseAndFinish(alias)),
  When(/^a waiting status of "([^"]+)"(?: with a timeout of (\d+) ms| under the default timeout)? is read in the (readable|machine-readable) form$/,
    (dsl, alias, timeout, form) => dsl.readWait(alias, { form: lookup(FORM, form, 'form'), timeoutMs: timeout === undefined ? undefined : parseBound(timeout) })),
  When(/^a waiting status of "([^"]+)" is started in the (readable|machine-readable) form, and the engine of "\1" is released while it waits$/,
    (dsl, alias, form) => dsl.releaseWhileWaiting(alias, lookup(FORM, form, 'form'))),
  When(/^a waiting status of an id no job has is read in the (readable|machine-readable) form$/,
    (dsl, form) => dsl.readWait(null, { form: lookup(FORM, form, 'form') })),
  When(/^the runtime is asked for (.+) "([^"]+)"$/, (dsl, request, value) => dsl.askRuntime(lookup(BOUND_REQUEST, request, 'bounded request'), value)),
  When(/^the runtime is asked for (.+[^"])$/, (dsl, request) => dsl.askRuntime(lookup(USAGE_REQUEST, request, 'request'))),

  Then(/^the delegation of "([^"]+)" printed the running report of "\1", then the still-running line for "\1" after (\d+) ms$/,
    (dsl, alias, bound) => dsl.confirmDelegationHandedBack(alias, Number(bound))),
  Then(/^the delegation of "([^"]+)" exited 0 within (\d+) ms of the job's record being created$/,
    (dsl, alias, ms) => dsl.confirmDelegationExitedWithin(alias, Number(ms))),
  Then(/^the delegation of "([^"]+)" exited (\d+)$/, (dsl, alias, status) => dsl.confirmDelegationExited(alias, Number(status))),
  Then(/^the engine of "([^"]+)" was alive when its delegation exited, and still is$/, (dsl, alias) => dsl.confirmEngineAliveAtExitAndNow(alias)),
  Then(/^the engine of "([^"]+)" is still alive$/, (dsl, alias) => dsl.confirmEngineAlive(alias)),
  Then(/^the delegation of "([^"]+)" printed the report of "\1" reading (succeeded|failed|cancelled)$/,
    (dsl, alias, state) => dsl.confirmDelegationReads(alias, state)),
  Then(/^the waiting status of "([^"]+)" printed the report of "\1" reading (succeeded|failed|cancelled), with no still-running line$/,
    (dsl, alias, state) => dsl.confirmWaitReads(alias, state)),
  Then(/^the result of "([^"]+)" carries what the engine of "\1" finally reported$/, (dsl, alias) => dsl.confirmResultCarriesFinalOutput(alias)),
  Then(/^the delegation of "([^"]+)" printed a record marked still running, with a maximum wait of (\d+) ms$/,
    (dsl, alias, bound) => dsl.confirmDelegationMarkedStillRunning(alias, Number(bound))),
  Then(/^beside those two marks, the record the delegation of "([^"]+)" printed has exactly the fields the background start of "([^"]+)" printed, each with the value a status of "\1" reads$/,
    (dsl, alias, background) => dsl.confirmFieldsAsBackgroundStart(alias, background)),
  Then(/^each form of "([^"]+)" printed what 0\.3\.1 printed, byte for byte, once the set-aside values are replaced$/,
    (dsl, alias) => dsl.confirmSameAsOracle(alias)),
  Then(/^each form of "([^"]+)" exited with the status 0\.3\.1 exited with$/, (dsl, alias) => dsl.confirmSameExitAsOracle(alias)),
  Then(/^the delegation of "([^"]+)" printed what the delegation of "([^"]+)" printed, once the set-aside values are replaced$/,
    (dsl, alias, other) => dsl.confirmSameOutput(alias, other)),
  Then(/^the usage of "([^"]+)" reads reported$/, (dsl, alias) => dsl.confirmUsageReported(alias)),
  Then(/^the usage of "([^"]+)" equals the usage of "([^"]+)", field for field$/, (dsl, alias, other) => dsl.confirmSameUsage(alias, other)),
  Then(/^the waiting status of "([^"]+)" returned between (\d+) and (\d+) ms after it started$/,
    (dsl, alias, min, max) => dsl.confirmWaitReturnedBetween(alias, Number(min), Number(max))),
  Then(/^the waiting status of "([^"]+)" printed the running report of "\1", then the still-running line for "\1" after (\d+) ms$/,
    (dsl, alias, bound) => dsl.confirmWaitHandedBack(alias, Number(bound))),
  Then(/^the waiting status of "([^"]+)" exited (\d+)$/, (dsl, alias, status) => dsl.confirmWaitExited(alias, Number(status))),
  Then(/^the waiting status of "([^"]+)" printed the record a status of "\1" reads, marked still running, with a timeout of (\d+) ms$/,
    (dsl, alias, ms) => dsl.confirmWaitMarkedStillRunning(alias, Number(ms))),
  Then(/^the waiting status of "([^"]+)" returned within (\d+) ms of the record of "\1" first reading ended$/,
    (dsl, alias, ms) => dsl.confirmWaitReturnedWithinOfTerminal(alias, Number(ms))),
  Then(/^the waiting status of "([^"]+)" printed what a one-shot status of "\1" prints in the same form, and exited 0$/,
    (dsl, alias) => dsl.confirmWaitSameAsOneShot(alias)),
  Then(/^the waiting status of "([^"]+)" returned within (\d+) ms of starting$/, (dsl, alias, ms) => dsl.confirmWaitReturnedWithinOfStart(alias, Number(ms))),
  Then(/^the waiting status returned within (\d+) ms of starting$/, (dsl, ms) => dsl.confirmWaitReturnedWithinOfStart(null, Number(ms))),
  Then(/^the waiting status said there is no Antigravity job with that id, and exited 1$/, (dsl) => dsl.confirmWaitSaysNoJob()),
  Then(/^the job store is byte for byte as it was before the (?:waiting status started|request)$/, (dsl) => dsl.confirmStoreUnchanged()),
  Then(/^the runtime refused the request as a usage error$/, (dsl) => dsl.confirmRefusedAsUsage()),
  Then(/^the still-running line the delegation of "([^"]+)" printed is the subagent definition's line template, with the id of "\1" and (\d+) filled in$/,
    (dsl, alias, bound) => dsl.confirmDelegationLineMatchesTemplate(alias, Number(bound))),
  Then(/^the still-running line the waiting status of "([^"]+)" printed is the subagent definition's line template, with the id of "\1" and (\d+) filled in$/,
    (dsl, alias, bound) => dsl.confirmWaitLineMatchesTemplate(alias, Number(bound))),
];

export const subagentSteps = [
  Given(/^the plugin runtime is a stand-in whose task call prints (.+), whose first waiting status of "([^"]+)" prints the same, whose second waiting status of "\2" prints (.+), and whose result of "\2" prints (.+)$/,
    (dsl, task, alias, second, result) => {
      const first = parseOutput(task);
      if (first.job !== alias) throw new InstrumentError(`the task call reports job "${first.job}", but the scenario waits on "${alias}"`);
      return dsl.planRuntime({ task: first, waits: [first, parseOutput(second)], result: parseOutput(result) });
    }),
  Given(/^the plugin runtime is a stand-in whose task call prints ((?:(?!, whose ).)+)$/, (dsl, task) => dsl.planRuntime({ task: parseOutput(task) })),

  When(/^the subagent is given the request "(.+)"$/, (dsl, request) => dsl.askSubagent(request)),

  Then(/^the subagent's runtime calls were, in order: (.+)$/, (dsl, list) => dsl.confirmRuntimeCalls(list)),
  Then(/^every shell call the subagent made named a timeout of (\d+) ms$/, (dsl, ms) => dsl.confirmEveryCallTimeout(Number(ms))),
  Then(/^the subagent's reply is the output of its last runtime call, unchanged$/, (dsl) => dsl.confirmReplyIsLastCallOutput()),
];
