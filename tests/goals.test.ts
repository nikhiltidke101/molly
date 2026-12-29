import test from "node:test";
import assert from "node:assert/strict";
import { applyCommand, readGoals, submitProposal } from "../db/goals";
import { goal, isolate, owner, recommendation } from "./goal-fixtures";

test("rejects missing, duplicate and multiple primary subjects, invalid dates and agent writes", async t => {
  isolate(t);
  for (const input of [{ primary: "" }, { primary: ["a", "b"] }, { related: [" /SUPPORT "] },
    { deadline: "2026-02-30" }, { windowDays: 0 }]) {
    await assert.rejects(owner({ type: "create", goal: { ...goal, ...input } as typeof goal }));
  }
  await assert.rejects(applyCommand("agent", { type: "create", goal }), /owner/);
  assert.equal((await readGoals()).goals.length, 0);
  const goalId = await owner({ type: "create", goal: { ...goal, related: [] } });
  await owner({ type: "edit", goalId, goal: { ...goal, target: 1500 } });
  await owner({ type: "create", goal: { ...goal, primary: "/pricing", related: [goal.primary] } });
  const { goals } = await readGoals();
  assert.equal(goals[1].primary, goals[0].related[0]);
  assert.equal(goals[1].target, 1500);
  assert.equal(goals[1].activity.length, 2);
});

test("rejecting a pending goal blocks its play and preserves the initial recommendation", async t => {
  isolate(t);
  const proposal = await recommendation();
  const match = await submitProposal(proposal);
  const goalId = match.goalId!;
  const playId = match.playId!;
  assert.equal((await readGoals()).goals[0].status, "proposed");
  await assert.rejects(owner({ type: "playDecision", goalId, playId, approve: true }), /goal first/);
  await owner({ type: "goalDecision", goalId, approve: false, reason: "Not relevant" });
  await assert.rejects(owner({ type: "playDecision", goalId, playId, approve: true }), /goal first/);
  assert.deepEqual(await submitProposal(proposal), match);
  assert.equal((await readGoals()).goals[0].rejection, "Not relevant");
});
