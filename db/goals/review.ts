import { goalSpec, normalize, sameScope, type Goal, type GoalState,
  type Match, type Recommendation, type Origin } from "./model";
import { GoalError, newGoal, newPlay, proposeChange } from "./records";

// Replaying an event returns the original decision, even after a rejection or an owner edit.
export function review(state: GoalState, input: Recommendation, selection?: string): Match {
  const report = input.reportVersionId ?? input.citation.versionId;
  const key = JSON.stringify([input.agent, report, input.recommendationId]);
  const prior = state.matches.find(m => m.key === key);
  if (prior && (!prior.result.choices || !selection)) return prior.result;
  const spec = goalSpec.parse(input.goal);
  const candidates = state.goals.filter(g => sameScope(g, spec));
  const active = candidates.filter(g => g.status === "active");
  const selected = selection ?? input.goalId;

  function remember(result: Match) {
    if (prior) prior.result = result;
    else state.matches.push({ key, result, recommendation: input });
    return result;
  }

  if (!selected && active.length > 1) return remember({ choices: active.map(g => g.id) });
  let goal: Goal | undefined = selected ? active.find(g => g.id === selected) : active[0];
  if (selected && !goal) throw new GoalError("Choose an active goal with matching measurements.");
  const origin: Origin = {
    agent: input.agent, recommendationId: input.recommendationId, reportVersionId: report,
    citation: input.citation, reconsider: input.reconsider,
  };
  goal ??= candidates.find(g => g.status === "proposed");
  const rejected = candidates.find(g => g.status === "rejected");
  if (!goal && rejected && !input.reconsider) return remember({ goalId: rejected.id });
  goal ??= newGoal(state, spec, input.citation, origin);
  const goalId = goal.id;
  const play = goal.plays.find(p => normalize(p.title) === normalize(input.play.title));
  if (!play || (play.status === "rejected" && input.reconsider)) {
    const created = newPlay(goal, input.play, input.citation, origin);
    return remember({ goalId, playId: created.id });
  }
  if (["proposed", "rejected"].includes(play.status)) return remember({ goalId, playId: play.id });

  // A normal suggestion only adds work. Removal, reordering and completion require
  // an explicit replacement checklist in the proposal and a separate owner review.
  const additions = input.play.tasks.filter(title => !play.tasks.some(t => normalize(t.title) === normalize(title)));
  const after = input.checklist ?? [
    ...play.tasks,
    ...additions.map((title, i) => ({ title, priority: play.tasks.length + i + 1, done: false })),
  ];
  const changeId = proposeChange(goal, play, after, origin, input.play.reason);
  return remember({ goalId, playId: play.id, changeId });
}
