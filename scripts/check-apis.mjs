// Smoke test against the live joke sources. Not part of npm run check or the PR checks: it
// depends on third-party uptime. A weekly workflow (.github/workflows/check-apis.yml) runs it.
// Usage: npm run check:apis   (Node 22.12+, the same as package.json engines)
// Uses the same source list and parsers as the popup (jokes.js), so they cannot drift.
// Each source must also answer an extension Origin with a matching Access-Control-Allow-Origin,
// which is what lets the popup read it; Node's fetch ignores CORS, so this checks it explicitly.
// The byjc API is the exception: its host permission covers it, so a missing header is only a note
// (it would start to matter if the permission were ever removed).
import { byjcApi, fallbackApis, fetchJokeFrom } from "../jokes.js";
import { checkCors } from "./cors-check.mjs";
import { retryOnce } from "./retry.mjs";

let passed = 0;
const apis = [byjcApi, ...fallbackApis];

for (const api of apis) {
  try {
    // One retry after a short delay, so a single 503 does not count as a failure.
    const joke = await retryOnce(async () => {
      const found = await fetchJokeFrom(api);
      try {
        await checkCors(api);
      } catch (error) {
        // A host permission lets the popup read the response without CORS, so report and carry on.
        if (!api.coveredByHostPermission) throw error;
        console.log(`NOTE ${error.message} (not needed: the host permission covers it)`);
      }
      return found;
    });
    passed++;
    console.log(`PASS ${api.name} (joke and CORS)\n  ${joke.setup}\n  ${joke.punchline || "(one-liner)"}`);
  } catch (error) {
    console.log(`FAIL ${api.name}: ${error.message}`);
  }
}

console.log(`\n${passed}/${apis.length} sources returned a usable joke`);
// The popup needs only one working source, but report any failure.
if (passed < apis.length) process.exitCode = 1;
