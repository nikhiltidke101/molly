import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute,jobById,reserve,recentJobs,type Research } from "../lib/jobs";

test("a run is durable before dispatch and retries cannot publish twice",async t=>{
  process.env.MOLLY_DATA_DIR=mkdtempSync(join(tmpdir(),"molly-jobs-"));
  delete process.env.DATABASE_URL;
  delete process.env.VERCEL;
  t.after(()=>rmSync(process.env.MOLLY_DATA_DIR!,{recursive:true,force:true}));
  const request={agent:"competitor_monitor" as const,topic:"",versionIds:[]};
  const {id}=await reserve(request,"chat");
  assert.equal((await jobById(id))?.status,"queued");
  let calls=0;
  const research:Research=async(job,trace)=>{
    await trace({name:"read_artifact",detail:"watchlist",at:Date.now()});
    return {name:"Report",text:"Coverage",citations:[]};
  };
  await Promise.all([1,2].map(()=>execute(id,research,async()=>{calls++;return id})));
  assert.equal(calls,1);
  assert.equal((await jobById(id))?.events.length,1);
  assert.equal((await jobById(id))?.status,"complete");
  const fail=await reserve(request,"manual");
  const failed=await execute(fail.id,research,async()=>{throw new Error("private details")});
  assert.equal(failed.status,"failed");
  assert.equal(failed.reportId,undefined);
  assert.ok(!failed.error?.includes("private details"));
  assert.equal((await recentJobs()).length,2);
});
