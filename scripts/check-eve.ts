// Exercise the built local channel. Never send a message or run a specialist.
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "eve/client";
import { cookieName, signIn } from "../lib/session";

async function check() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const socket = listener.address();
  assert(socket && typeof socket !== "string");
  const port = String(socket.port);
  listener.close();
  await once(listener, "close");
  const email = (process.env.MOLLY_OWNER_EMAIL = "owner@example.org");
  const password = (process.env.MOLLY_OWNER_PASSWORD = randomUUID());
  const secret = (process.env.MOLLY_SESSION_SECRET = randomUUID());
  const cookie = cookieName + "=" + (await signIn(email, password));
  const root = await mkdtemp(join(tmpdir(), "molly-eve-"));
  const child = spawn(process.execPath, [".output/server/index.mjs"], {
    cwd: "agents/molly",
    env: {
      PATH: process.env.PATH,
      HOME: root,
      NODE_ENV: "production",
      PORT: port,
      HOST: "127.0.0.1",
      NITRO_HOST: "127.0.0.1",
      NITRO_PORT: port,
      MOLLY_OWNER_EMAIL: email,
      MOLLY_OWNER_PASSWORD: password,
      MOLLY_SESSION_SECRET: secret,
      MOLLY_DATA_DIR: root,
    },
    stdio: "ignore",
  });
  const baseUrl = "http://127.0.0.1:" + port;
  try {
    const client = new Client({ baseUrl });
    const owner = new Client({ baseUrl, headers: { cookie } });
    for (let i = 0; i < 40 && child.exitCode === null; i++) {
      try {
        await client.health();
        break;
      } catch {
        await delay(200);
      }
    }
    assert.equal((await client.health()).status, "ready");
    await assert.rejects(
      client.sessions.create(),
      (e: unknown) => e instanceof Error && "status" in e && (e.status === 401 || e.status === 403),
    );
    const { session } = await owner.sessions.create();
    await session.end();
    console.log("Local Eve denied the anonymous request and opened and closed an owner session.");
  } finally {
    if (child.exitCode === null) {
      const closed = once(child, "close");
      child.kill();
      await closed;
    }
    await rm(root, { recursive: true, force: true });
  }
}
check().catch(() => {
  console.error("Eve access check failed. Build the local agent first.");
  process.exitCode = 1;
});
