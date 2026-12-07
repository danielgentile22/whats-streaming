// Builds site/data.json: this week's trending movies and shows on TMDB,
// with US content ratings and where each one can be streamed.
// Streaming availability comes from TMDB, which sources it from JustWatch.
//
// The result is validated before it is written. If TMDB returns something
// empty or malformed, this exits non-zero and leaves the old file alone.

import { writeFile } from "node:fs/promises";
import { buildData } from "./tmdb.mjs";
import { validateData } from "./validate-data.mjs";

try {
  process.loadEnvFile();
} catch {
  // No .env file; expect TMDB_TOKEN in the environment (GitHub Actions).
}

const TOKEN = process.env.TMDB_TOKEN;
if (!TOKEN) {
  console.error("Missing TMDB_TOKEN. Put it in .env (see README).");
  process.exit(1);
}

// 20 titles per page. About half of trending is still in theaters, so fetch
// extra to leave a full list once the page filters to streaming titles.
const TRENDING_PAGES = 6;
const OUT_PATH = new URL("../site/data.json", import.meta.url);

async function tmdb(path) {
  const res = await fetch(`https://api.themoviedb.org/3${path}`, {
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`TMDB ${res.status} on ${path}: ${await res.text()}`);
  return res.json();
}

const data = await buildData({ get: tmdb, pages: TRENDING_PAGES });

const errors = validateData(data);
if (errors.length) {
  console.error("Refusing to write site/data.json, the fetched data failed validation:");
  for (const e of errors.slice(0, 20)) console.error(`  - ${e}`);
  if (errors.length > 20) console.error(`  ... and ${errors.length - 20} more`);
  process.exit(1);
}

await writeFile(OUT_PATH, JSON.stringify(data, null, 2));
console.log(`Wrote ${data.titles.length} titles to site/data.json`);
