import { read, update } from "../workspace";
import { readVersion, resolveCitation } from "../../lib/store";
import { commandSpec, recommendationSchema, type Command, type GoalState, type Recommendation } from "./model";
import { candidates } from "./extract";
import { decideChange, decideGoal, decidePlay, editGoal, GoalError, newGoal, newPlay, recordValue,
  requireRecord, toggleTask } from "./records";
import { review } from "./review";

export * from "./model";
export { GoalError };

const empty = (): GoalState => ({ goals: [], matches: [] });
export async function readGoals() {
  return (await read<GoalState>("goals", "workspace")) ?? empty();
}

// The single-owner workspace serializes a decision and its audit entry in one write.
async function transact<T>(action: (state: GoalState) => T): Promise<T> {
  let result!: T;
  await update<GoalState>("goals", "workspace", (state = empty()) => {
    result = action(state);
    return state;
  });
  return result;
}

async function verify(evidence: { versionId: string; locator: string }) {
  if (!(await resolveCitation(evidence))) throw new GoalError("This source could not be verified.");
}

// This is the only mutation exposed to agents. No decision or task writes are accepted.
export async function submitProposal(input: Recommendation) {
  const recommendation = recommendationSchema.parse(input);
  await verify(recommendation.citation);
  if (recommendation.reportVersionId) {
    const report = await readVersion(recommendation.reportVersionId);
    if (report?.kind !== "report") throw new GoalError("The source report is unavailable.");
  }
  return transact(state => review(state, recommendation));
}

export async function applyCommand(actor: "owner" | "agent", input: Command) {
  if (actor !== "owner") throw new GoalError("Only the owner can change goals and tasks.");
  const command = commandSpec.parse(input);
  if ("citation" in command && command.citation) await verify(command.citation);
  const item = command.type === "import" ? await readVersion(command.citation.versionId) : undefined;
  return transact(state => {
    if (command.type === "create") {
      const goal = newGoal(state, command.goal, command.citation);
      if (command.play) newPlay(goal, command.play, command.citation);
      return goal.id;
    }
    const goal = requireRecord(state.goals.find(g => g.id === command.goalId));
    switch (command.type) {
      case "edit": editGoal(goal, command.goal); break;
      case "play":
        if (goal.status !== "active") throw new GoalError("Choose an active goal.");
        newPlay(goal, command.play, command.citation);
        break;
      case "goalDecision": decideGoal(goal, command.approve, command.reason); break;
      case "measure": recordValue(goal, { end: command.end, value: command.value }); break;
      case "import": {
        const candidate = candidates(goal, requireRecord(item)).find(c =>
          c.citation.locator === command.citation.locator && c.field === command.field);
        if (!candidate || (candidate.end && candidate.end !== command.end)) {
          throw new GoalError("Choose a matching subject, metric and period.");
        }
        if (candidate.missing.length && !command.confirm) throw new GoalError("Confirm the missing fields first.");
        recordValue(goal, { end: command.end, value: candidate.value, citation: candidate.citation, field: candidate.field });
        break;
      }
      case "choose": {
        const match = requireRecord(state.matches.find(m => m.key === command.key));
        if (match.result.goalId === goal.id) break;
        if (!match.result.choices?.includes(goal.id)) throw new GoalError("This choice is no longer available.");
        review(state, match.recommendation, goal.id);
        break;
      }
      default: {
        const play = requireRecord(goal.plays.find(p => p.id === command.playId));
        if (command.type === "playDecision") decidePlay(goal, play, command.approve, command.reason);
        if (command.type === "changeDecision") decideChange(goal, play, command.changeId, command.approve, command.reason);
        if (command.type === "toggle") toggleTask(goal, play, command.revision, command.index, command.done);
      }
    }
    return goal.id;
  });
}
