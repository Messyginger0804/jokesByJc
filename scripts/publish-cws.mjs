// CLI for the Chrome Web Store steps in .github/workflows/release.yml and cws-check.yml.
// Usage: node scripts/publish-cws.mjs check
//        node scripts/publish-cws.mjs publish <zip> <version>
// Env: CWS_ACCESS_TOKEN, CWS_PUBLISHER_ID, CWS_ITEM_ID. All logic is in cws-publish-lib.mjs.
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { runCheck, runPublish } from "./cws-publish-lib.mjs";

const [command, zipPath, expectedVersion] = process.argv.slice(2);
const deps = { env: process.env, fetch, sleep, log: console.log, readZip: readFile };

if (command === "check") {
  process.exitCode = await runCheck(deps);
} else if (command === "publish" && zipPath && expectedVersion) {
  process.exitCode = await runPublish({ zipPath, expectedVersion, ...deps });
} else {
  console.error("Usage: publish-cws.mjs check | publish <zip> <version>");
  process.exitCode = 2;
}
