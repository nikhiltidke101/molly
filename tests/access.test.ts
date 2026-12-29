import test from "node:test";
import assert from "node:assert/strict";
import { isOwner, signIn, cookieName } from "../lib/session";

test("hosted owner identity is checked on every request including after account changes", async()=>{
  process.env.MOLLY_LOCAL="1";
  process.env.VERCEL="1";
  process.env.MOLLY_SESSION_SECRET=crypto.randomUUID();
  process.env.MOLLY_OWNER_PASSWORD=crypto.randomUUID();
  const email=process.env.MOLLY_OWNER_EMAIL="owner@example.org";
  assert.equal(await isOwner(new Headers()),false);
  assert.equal(await signIn(email,"wrong"),undefined);
  assert.equal(await signIn("other@example.org",process.env.MOLLY_OWNER_PASSWORD),undefined);
  const token=await signIn(email,process.env.MOLLY_OWNER_PASSWORD);
  const headers=new Headers({cookie:cookieName+"="+token});
  assert.equal(await isOwner(headers),true);
  process.env.MOLLY_OWNER_EMAIL="other@example.org";
  assert.equal(await isOwner(headers),false);
});
