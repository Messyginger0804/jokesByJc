import { describe, expect, it } from "vitest";
import { referencedAssets, uncoveredShippedFiles } from "../../scripts/package-guards.mjs";

describe("uncoveredShippedFiles", () => {
  const include = ["background.js", "popup.js"];

  it("reports a shipped first-party .js file missing from the coverage include", () => {
    expect(uncoveredShippedFiles(["background.js", "storage.js", "popup.html"], include)).toEqual(["storage.js"]);
  });

  it("ignores vendor files, non-JS files and covered files", () => {
    expect(uncoveredShippedFiles(["vendor/confetti.js", "styles.css", "popup.js"], include)).toEqual([]);
  });
});

describe("referencedAssets", () => {
  it("finds CSS url() paths relative to the stylesheet and skips data, http and fragment urls", () => {
    const css = '.a{background:url(images/a.png)}.b{background:url("x/b.svg?v=1")}.c{background:url(data:image/png;base64,AA)}.d{background:url(https://e.com/f.png)}.e{filter:url(#f)}';
    expect([...referencedAssets("styles.css", css)]).toEqual(["images/a.png", "x/b.svg"]);
    expect([...referencedAssets("css/site.css", ".a{background:url(a.png)}")]).toEqual(["css/a.png"]);
  });

  it("finds quoted images/ paths in JS and HTML but not templated ones", () => {
    const js = 'const a = "images/lol.png"; const b = `./images/cool.png`; const c = `images/${name}.png`;';
    expect([...referencedAssets("popup.js", js)]).toEqual(["images/lol.png", "images/cool.png"]);
    expect([...referencedAssets("popup.html", '<img src="images/intro.png" />')]).toEqual(["images/intro.png"]);
  });
});
