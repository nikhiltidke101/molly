import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getText, putText, deleteText, read, list, update } from "../db/workspace";

test("workspace transactions isolate records and roll back on failure",async(t)=>{
  process.env.MOLLY_DATA_DIR=mkdtempSync(join(tmpdir(),"molly-data-"));
  delete process.env.VERCEL;
  delete process.env.DATABASE_URL;
  t.after(()=>rmSync(process.env.MOLLY_DATA_DIR!,{recursive:true,force:true}));
  await Promise.all(Array.from({length:10},()=>update<number>("runs","a",(v=0)=>v+1)));
  assert.equal(await read("runs","a"),10);
  await assert.rejects(update("runs","a",()=>{throw new Error("simulate failure")}));
  assert.deepEqual(await list("runs"),[10]);
  await putText("v1","test");
  await assert.rejects(putText("v1","other"));
  assert.equal(await getText("v1"),"test");
  await deleteText("v1");
  await assert.rejects(getText("v1"));
  process.env.VERCEL="1";
  await assert.rejects(read("runs","a"),/DATABASE_URL/);
});
