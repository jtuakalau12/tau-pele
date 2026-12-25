import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { readPage, stampPage } from "../scripts/stamp.js";

test("the page version matches the files in src", () => {
  const html = readPage();
  assert.equal(html, stampPage(html), "Run npm run stamp after changing a file in src.");
});

test("the page loads every source file by version", () => {
  const html = readPage();
  for (const file of readdirSync(new URL("../src/", import.meta.url))) {
    assert.match(html, new RegExp(`"\\./src/${file.replace(".", "\\.")}\\?v=\\w+"`), file);
  }
});
