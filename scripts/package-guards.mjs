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
