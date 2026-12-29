import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const baseURL = "http://127.0.0.1:3947";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 45000,
  use: { baseURL, trace: "retain-on-failure", channel: "chrome" },
  webServer: {
    command: "pnpm exec next start --hostname 127.0.0.1 --port 3947",
    url: baseURL,
    env: {
      MOLLY_DATA_DIR: mkdtempSync(join(tmpdir(), "molly-test-")),
      MOLLY_LOCAL: "1",
      MOLLY_EXTRACTIVE_CHAT: "1",
      DATABASE_URL: "",
      BLOB_READ_WRITE_TOKEN: "",
    },
  },
});
