import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { list } from "../db/workspace";
import {
  csvRows, history, jsonLocator, listItems, listSummaries, passages, readVersion,
  resolveCitation, saveItem, searchStore, StoreInputError,
} from "../lib/store";

function isolate(t: TestContext) {
  const previous = { MOLLY_DATA_DIR: process.env.MOLLY_DATA_DIR, DATABASE_URL: process.env.DATABASE_URL, VERCEL: process.env.VERCEL };
  const dir = mkdtempSync(join(tmpdir(), "molly-store-"));
  process.env.MOLLY_DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.VERCEL;
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });
}

const csv = { name: "companies.csv", format: "csv", kind: "document" } as const;

test("concurrent same-name uploads remain immutable and restricted search only reads selected versions", async (t) => {
  isolate(t);
  const versions = await Promise.all(["Glean", "Slack"].map((name) => saveItem({
    ...csv, text: "company,notes\n" + name + ',"First, ""A""\nSecond"\n',
  })));
  const [previous, current] = versions.sort((a, b) => a.version - b.version);
  assert.equal(previous.id, current.id);
  assert.notEqual(previous.versionId, current.versionId);
  const files = await listSummaries();
  assert.equal(files.length, 1);
  assert.equal(files[0].versionId, current.versionId);
  assert.deepEqual((await history(current.id)).map((v) => v.version), [2, 1]);
  const [record] = csvRows(previous);
  assert.equal(record.values.notes, 'First, "A"\nSecond');
  const citation = { versionId: previous.versionId, locator: "csv:2" };
  assert.match((await resolveCitation(citation))!.passage.text, new RegExp(record.values.company));
  assert.equal(await resolveCitation({ ...citation, locator: "csv:3" }), undefined);
  assert.equal(await resolveCitation({ ...citation, versionId: previous.versionId + "-missing" }), undefined);
  assert.equal((await searchStore(record.values.company)).length, 0);
  assert.equal((await searchStore("", { versionIds: [] })).length, 0);
  await saveItem({ ...csv, name: "other.csv", text: previous.text });
  const restricted = await searchStore(record.values.company, { versionIds: [previous.versionId] });
  assert.deepEqual(restricted.map((hit) => hit.versionId), [previous.versionId]);
});

test("Markdown sections, CSV records and escaped JSON fields resolve at exact locations", async (t) => {
  isolate(t);
  const doc = await saveItem({ kind: "document", name: "brief.md", format: "md", text: "# Intro\nA paragraph\n\n## Details\n- A\n- B" });
  const block = (await resolveCitation({ versionId: doc.versionId, locator: "md:5" }))!.passage;
  assert.equal(block.section, "Details");
  assert.equal(block.text, "- B");
  const json = await saveItem({ kind: "document", name: "data.json", format: "json", text: '{"x/y":[{"~value":0}],"x":{"y":false}}' });
  const locator = jsonLocator(["x/y", 0, "~value"]);
  assert.equal(locator, "json:/x~1y/0/~0value");
  assert.equal((await resolveCitation({ versionId: json.versionId, locator }))?.passage.value, 0);
  assert.equal(passages(json)[1].value, false);
  assert.equal((await readVersion(json.versionId))?.text, json.text);
});

test("malformed documents and broken citations never enter the library", async (t) => {
  isolate(t);
  for (const text of ["a,b\n1", 'a,b\n"quote,1', "a,a\n1,2", "a,b\n", "\0", " "]) {
    await assert.rejects(saveItem({ ...csv, text }), StoreInputError);
  }
  await assert.rejects(saveItem({ ...csv, format: "json", text: "{" }), StoreInputError);
  await assert.rejects(saveItem({
    name: "Report", format: "md", kind: "report", text: "No such input", citations: [{ versionId: "missing", locator: "md:1" }],
  }), StoreInputError);
  assert.deepEqual(await listItems(), []);
});

test("run and reply keys are idempotent and public captures stay tied to their report", async (t) => {
  isolate(t);
  const report = {
    kind: "report", name: "Weekly", format: "md", text: "Launch [1]", key: "run-1", runId: "run-1",
    sources: [{ url: "https://example.org", at: 1700000000000, text: "First announcement" }],
    citations: [{ versionId: "run-1", locator: "web:1" }],
  } as const;
  const run = { ...report, sources: [...report.sources], citations: [...report.citations] };
  await Promise.all([saveItem(run), saveItem(run)]);
  assert.equal((await list<string>("objects")).length, 1);
  await saveItem({ ...run, key: "run-2", runId: "run-2", citations: [], sources: [{ ...run.sources[0], text: "Changed" }] });
  const source = await resolveCitation(run.citations[0]);
  assert.equal(source?.passage.text, "First announcement");
  assert.equal(source?.passage.source?.at, run.sources[0].at);
  const reply = { name: "Summary", text: "Reply [1]", kind: "reply" as const, format: "md" as const, key: "reply-1", citations: run.citations };
  await saveItem(reply);
  await saveItem(reply);
  assert.equal((await listItems()).length, 3);
  assert.deepEqual((await readVersion("reply-1"))?.citations, run.citations);
});

test("a failed object write or metadata commit cannot expose a broken item",async t=>{
  isolate(t);
  await listSummaries();
  const {DatabaseSync}=await import("node:sqlite");
  const db=new DatabaseSync(join(process.env.MOLLY_DATA_DIR!,"workspace.sqlite"));
  t.after(()=>db.close());
  for(const name of ["objects","store"]){
    db.exec("CREATE TRIGGER simulate_error BEFORE INSERT ON records WHEN NEW.collection='"+name+"' BEGIN SELECT RAISE(ABORT,'test failure'); END");
    await assert.rejects(saveItem({...csv,text:"company,visits\nGlean,100"}),/test failure/);
    assert.deepEqual(await listSummaries(),[]);
    db.exec("DROP TRIGGER simulate_error");
  }
});
