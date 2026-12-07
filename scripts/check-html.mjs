// Basic sanity checks on the static page, without a browser.
//
//   node scripts/check-html.mjs [path]
//
// Catches the mistakes that would ship a blank or broken page: missing
// document basics, a broken local link, an element id the script looks up
// that no longer exists, or a syntax error in the inline script.

import { readFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

export async function checkHtml(path) {
  const html = await readFile(path, "utf8");
  const errors = [];
  const need = (ok, msg) => ok || errors.push(msg);

  need(/^<!doctype html>/i.test(html.trimStart()), "does not start with <!doctype html>");
  need(/<html\s[^>]*lang="[^"]+"/i.test(html), "<html> has no lang attribute");
  need(/<meta\s+charset="utf-8"/i.test(html), "no <meta charset=\"utf-8\">");
  need(/<meta\s+name="viewport"/i.test(html), "no viewport meta tag");
  need(/<title>[^<]+<\/title>/i.test(html), "no non-empty <title>");

  for (const tag of ["html", "head", "body", "style", "script", "main"]) {
    const opens = html.match(new RegExp(`<${tag}[\\s>]`, "gi"))?.length ?? 0;
    const closes = html.match(new RegExp(`</${tag}>`, "gi"))?.length ?? 0;
    need(opens === closes, `<${tag}> opened ${opens} time(s) but closed ${closes} time(s)`);
  }

  // Local files the page links to must exist next to it.
  const dir = dirname(path);
  for (const [, ref] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    if (/^(https?:|data:|mailto:|#|\$\{)/.test(ref)) continue;
    try {
      await access(join(dir, ref.split(/[?#]/)[0]));
    } catch {
      errors.push(`links to ${ref}, which does not exist`);
    }
  }

  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  need(scripts.length > 0, "no inline <script>");
  scripts.forEach((code, i) => {
    try {
      new vm.Script(code, { filename: `inline-script-${i}` });
    } catch (err) {
      errors.push(`inline script ${i} has a syntax error: ${err.message}`);
    }
  });

  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const code of scripts) {
    const lookedUp = new Set([...code.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]));
    for (const id of lookedUp) need(ids.has(id), `script looks up #${id}, which is not in the page`);
    need(/fetch\(`?data\.json/.test(code), "script no longer loads data.json");
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2] ?? fileURLToPath(new URL("../site/index.html", import.meta.url));
  const errors = await checkHtml(path);
  if (errors.length) {
    console.error(`${path}: ${errors.length} problem(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`${path}: looks sane`);
}
