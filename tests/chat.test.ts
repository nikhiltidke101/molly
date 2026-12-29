import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beginTurn, conversation, reply, saveReply } from "../lib/conversations";
import { saveItem, listItems } from "../lib/store";

test("Chat resumes, honors attachment versions, rejects unknown citations and saves once on request", async (t) => {
  delete process.env.VERCEL;
  delete process.env.DATABASE_URL;
  process.env.MOLLY_DATA_DIR = mkdtempSync(join(tmpdir(), "chat-"));
  t.after(() => rmSync(process.env.MOLLY_DATA_DIR!, { recursive: true, force: true }));
  const first = await saveItem({ name: "guide.md", kind: "document", format: "md", text: "Use Glean" });
  await saveItem({ name: "guide.md", kind: "document", format: "md", text: "Use Slack" });
  await beginTurn("test", "Compare", [first.versionId], "one");
  await reply("test", "one", async (c, q, hits) => {
    assert.match(hits[0], /Glean/);
    return { text: "Glean [1]", session: "session-1" };
  });
  assert.equal((await listItems()).length, 1);
  const [a, b] = await Promise.all([saveReply("test", "one"), saveReply("test", "one")]);
  assert.equal(a.versionId, b.versionId);
  assert.equal(a.citations?.[0].versionId, first.versionId);
  const c = await beginTurn("test", "Follow up", [], "two");
  assert.equal(c.session, "session-1");
  await reply("test", "two", async () => ({ text: "Unsupported [999]" }));
  assert.ok((await conversation("test"))?.turns[1].error);
});
