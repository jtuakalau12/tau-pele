import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

export function readPage() {
  return readFileSync(new URL("index.html", root), "utf8");
}

/** Browsers cache each file separately, so every file shares one version and they can only change together. */
export function stampPage(html) {
  const files = readdirSync(new URL("src/", root)).sort();
  const hash = createHash("sha256");
  for (const file of files) hash.update(file).update(readFileSync(new URL(`src/${file}`, root)));
  return html.replace(/\?v=\w+/g, `?v=${hash.digest("hex").slice(0, 10)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL("index.html", root), stampPage(readPage()));
}
