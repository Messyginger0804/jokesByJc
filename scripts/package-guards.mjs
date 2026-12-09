// Pure helpers for scripts/check-package.mjs, kept separate so they can be unit tested.
import { posix } from "node:path";

// Shipped first-party .js files (not vendor/) that the vitest coverage include does not list,
// so a new runtime file cannot escape the 100% gate.
export function uncoveredShippedFiles(shippedFiles, coverageInclude) {
  return shippedFiles.filter((file) => file.endsWith(".js") && !file.startsWith("vendor/") && !coverageInclude.includes(file));
}

// Asset paths referenced from a shipped CSS, JS or HTML file: CSS url(...) values and quoted
// "images/..." strings. Paths are resolved against the package root (url() against the CSS file).
export function referencedAssets(file, source) {
  const refs = new Set();
  if (file.endsWith(".css")) {
    for (const [, , ref] of source.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/g)) {
      if (!/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(ref.trim())) refs.add(posix.join(posix.dirname(file), ref.trim().split(/[?#]/)[0]));
    }
  } else {
    for (const [, ref] of source.matchAll(/["'`](?:\.\/)?(images\/[^"'`\s${}]+)["'`]/g)) refs.add(ref);
  }
  return refs;
}

// Relative modules a shipped JS file imports (static, dynamic or re-exported), resolved against the file.
export function importedModules(file, source) {
  const refs = new Set();
  for (const [, , ref] of source.matchAll(/(?<![\w$.])(?:from\s*|import\s*\(?\s*)(["'])(\.\/[^"']+)\1/g)) refs.add(posix.join(posix.dirname(file), ref));
  return refs;
}

// Local src/href values in HTML (remote http(s) urls are skipped).
export function htmlReferences(html) {
  const refs = new Set();
  for (const [, , ref] of html.matchAll(/(?:src|href)=(["'])([^"']+)\1/g)) if (!/^https?:/.test(ref)) refs.add(ref);
  return refs;
}

// Version of the newest changelog entry: the first "## 4.5" (or "## v4.5 - date") heading.
export function changelogVersion(markdown) {
  return markdown.match(/^##\s+v?(\d+(?:\.\d+){0,3})\b/m)?.[1];
}

// Version named in the title of store/SUBMISSION.md ("... Jokes By JC v4.5").
export function submissionVersion(markdown) {
  return markdown.match(/^#\s.*\bv(\d+(?:\.\d+){0,3})\s*$/m)?.[1];
}
