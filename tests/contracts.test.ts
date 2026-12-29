import test from "node:test";
import assert from "node:assert/strict";
import { approvalSchema,citationSchema,requestSchema,specialists } from "../lib/contracts";

test("specialists share a request contract and stable evidence locators",()=>{
  for(const agent of specialists) assert.equal(requestSchema.parse({agent}).agent,agent);
  assert.equal(requestSchema.safeParse({agent:"molly"}).success,false);
  for (const locator of ["md:1","csv:18","json:/stats/0","web:2"]) {
    assert.ok(citationSchema.safeParse({versionId:"v1",locator}).success);
    assert.equal(citationSchema.safeParse({locator}).success,false);
  }
  for(const locator of ["md:0","web:","csv:1","json","csv:-1"]) assert.equal(citationSchema.safeParse({versionId:"v1",locator}).success,false);
  assert.equal(approvalSchema.safeParse({id:"a",decision:"maybe"}).success,false);
});
