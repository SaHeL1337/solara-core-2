import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { build } from "vite";

// Use the same Markdown imports and search index that ship in the browser.
const bundle = await build({
  configFile: false,
  logLevel: "silent",
  build: {
    write: false,
    lib: { entry: "src/wiki/library.ts", formats: ["es"] },
    minify: false,
  },
});
const code = bundle[0].output[0].code;
const { articles, search } = await import(
  "data:text/javascript;base64," + Buffer.from(code).toString("base64")
);
const directory = "src/wiki/articles/";
test("every wiki file has a unique route, real art and valid section links", () => {
  assert.deepEqual(
    articles.map((a) => a.slug + ".md").sort(),
    readdirSync(directory)
      .filter((f) => f.endsWith(".md"))
      .sort(),
  );
  for (const article of articles) {
    const { slug, sections } = article;
    assert.ok(existsSync("public" + article.image), slug);
    assert.ok(article.title && article.summary && sections.length, slug);
    assert.equal(new Set(sections.map((s) => s.id)).size, sections.length, slug);
    for (const s of sections) assert.ok(s.id && s.paragraphs.length, slug);
    const md = readFileSync(directory + slug + ".md", "utf8");
    for (const [, url] of md.matchAll(/\]\(([^)]+)\)/g)) {
      const [file, id] = url.split("#");
      const target = articles.find((a) => a.slug + ".md" === file);
      assert.ok(
        target && (!id || target.sections.some((s) => s.id === id)),
        slug + " links to " + url,
      );
    }
  }
});
test("search ranks names, aliases and relevant sections", () => {
  for (const a of articles) assert.equal(search(a.title)[0].article.slug, a.slug);
  assert.equal(search("trade")[0].article.slug, "trading");
  for (const term of ["rift", "wormhole", "wormholes"]) {
    const { article } = search(term)[0];
    assert.equal(article.title, "Rifts");
    assert.equal(article.slug, "wormholes");
    assert.equal(article.path, "/wormholes");
    assert.ok(article.sections.some((s) => s.id === "closing-a-rift"));
  }
  assert.equal(search("wormhole REWARDS")[0].section.id, "rewards");
  assert.equal(search("siege 100 points")[0].section.id, "progress");
  assert.equal(search("zyxwv").length, 0);
});

test("every building has a return link and two reference sections", () => {
  const buildings = articles.filter((a) => a.buildingType);
  const config = JSON.parse(readFileSync("../backend/src/config/buildings.json", "utf8"));
  assert.deepEqual(buildings.map((a) => a.buildingType).sort(), Object.keys(config).sort());
  for (const a of buildings) {
    assert.equal(a.path, "/buildings#" + a.buildingType);
    assert.deepEqual(
      a.sections.map((s) => s.id),
      ["building-stages", "levels-and-costs"],
    );
  }
});
