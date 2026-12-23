import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const root = path.join(import.meta.dirname, "..");

test("the iPhone page shows the crystal before it loads anything else", { skip: process.platform === "win32" }, t => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), "site-"));
  t.after(() => fs.rmSync(site, { recursive: true }));
  fs.writeFileSync(path.join(site, "music.html"), "");
  execFileSync("bash", [path.join(root, "mobile/publish-web.sh"), site]);

  const page = fs.readFileSync(path.join(site, "play/index.html"), "utf8");
  const [head, body] = page.split(/<body[^>]*>/);
  assert.doesNotMatch(page, /rel="stylesheet"/);
  assert.doesNotMatch(head, /<script/);
  assert.match(body.trimStart(), /^<div id="launch"/);
  const style = body.slice(body.indexOf("<style>"), body.indexOf("</style>"));
  for (const name of ["app", "phone"]) assert.ok(style.includes(fs.readFileSync(path.join(root, `app/css/${name}.css`), "utf8").trim()), name);

  const files = [...body.matchAll(/(?:src|href)="([^"?#:]+)/g)].map(([, name]) => name);
  assert.equal(files[0], "launch/crystal.png");
  for (const name of files) assert.ok(fs.existsSync(path.join(site, "play", name)), name);
  assert.equal((head.match(/apple-touch-startup-image/g) || []).length, 12);
});
