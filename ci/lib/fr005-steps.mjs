//status: Approved
import { Given, Then, When } from './feature-runner.mjs';

export const defaultSettingsSteps = [
  Given(/^a project with the planted defect$/, (dsl) => dsl.projectWithPlantedDefect()),
  Given(/^a task job that named only the model "([^"]+)" ran in a project with the planted defect$/, (dsl, model) =>
    dsl.earlierTaskNamingOnlyModel(model)),
  Given(/^a review naming no model or effort ran on the installed Antigravity in a project with the planted defect$/, (dsl) =>
    dsl.installedReviewNamingNothing()),

  When(/^a (task|review) naming no model or effort is delegated to Antigravity$/, (dsl, leg) => dsl.delegateNamingNothing(leg)),
  When(/^a (task|review) naming only its (\S+) "([^"]+)" is delegated to Antigravity$/, (dsl, leg, setting, value) =>
    dsl.delegateNamingOnly(leg, setting, value)),
  When(/^a (task|review) naming model "([^"]+)" and effort "([^"]+)" is delegated to Antigravity$/, (dsl, leg, model, effort) =>
    dsl.delegateNamingBoth(leg, model, effort)),
  When(/^a follow-up on that job naming no model or effort is delegated to Antigravity$/, (dsl) => dsl.followUpNamingNothing()),

  Then(/^the plugin documents its default model as "([^"]+)" and its default effort as "([^"]+)", and no other default model or effort$/, (dsl, model, effort) =>
    dsl.confirmDocumentedDefaults(model, effort)),
  Then(/^the engine was asked for model "([^"]+)" and effort "([^"]+)"$/, (dsl, model, effort) => dsl.confirmEngineAskedFor(model, effort)),
  Then(/^the result carries model "([^"]+)" and effort "([^"]+)"$/, (dsl, model, effort) => dsl.confirmResultCarries(model, effort)),
  Then(/^the engine was asked to continue the earlier job's conversation$/, (dsl) => dsl.confirmContinuedEarlierConversation()),
  Then(/^the job reads succeeded, verified by the turn it ran in a new conversation$/, (dsl) => dsl.confirmSucceededAndVerified()),
  Then(/^the result reads model "([^"]+)", confirmed by the engine$/, (dsl, model) => dsl.confirmModelConfirmedAs(model)),
  Then(/^the result reads effort "([^"]+)", unconfirmed by the engine$/, (dsl, effort) => dsl.confirmEffortUnconfirmedAs(effort)),
  Then(/^the review's findings satisfy the shipped findings schema$/, (dsl) => dsl.confirmFindingsSatisfySchema()),
  Then(/^the project is unchanged$/, (dsl) => dsl.confirmProjectUnchanged()),
];
