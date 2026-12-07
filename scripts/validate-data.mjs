// Checks the shape of site/data.json, so empty or broken data never ships.
//
//   node scripts/validate-data.mjs [path] [--max-age-hours N]
//
// Exits non-zero and lists the problems if the file is invalid.
// --max-age-hours also fails when generatedAt is older than N hours, which CI
// uses right after a fetch to be sure it is publishing fresh data.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// A normal week has about 100 titles. Far fewer means TMDB returned a partial
// or broken response, and the last good deploy is better than a thin page.
export const MIN_TITLES = 20;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v.length > 0;
const isStrOrNull = (v) => v === null || typeof v === "string";
const isUrl = (v) => typeof v === "string" && /^https:\/\/\S+$/.test(v);

function checkProviderList(list, where, errors) {
  if (!Array.isArray(list)) return errors.push(`${where} is not an array`);
  list.forEach((p, i) => {
    const at = `${where}[${i}]`;
    if (!isObj(p)) return errors.push(`${at} is not an object`);
    if (!isStr(p.id)) errors.push(`${at}.id is missing`);
    if (!isStr(p.name)) errors.push(`${at}.name is missing`);
    if (!isUrl(p.logo)) errors.push(`${at}.logo is not an https URL`);
  });
}

function checkTitle(t, i, errors) {
  const at = `titles[${i}]`;
  if (!isObj(t)) return errors.push(`${at} is not an object`);
  if (t.rank !== i + 1) errors.push(`${at}.rank is ${t.rank}, expected ${i + 1}`);
  if (!Number.isInteger(t.id) || t.id <= 0) errors.push(`${at}.id is not a positive integer`);
  if (t.type !== "movie" && t.type !== "tv") errors.push(`${at}.type is ${JSON.stringify(t.type)}, expected "movie" or "tv"`);
  if (!isStr(t.title)) errors.push(`${at}.title is missing`);
  if (!(t.year === null || /^\d{4}$/.test(t.year))) errors.push(`${at}.year is not a 4-digit string or null`);
  if (typeof t.overview !== "string") errors.push(`${at}.overview is not a string`);
  if (!(t.poster === null || isUrl(t.poster))) errors.push(`${at}.poster is not an https URL or null`);
  if (!isStrOrNull(t.rating)) errors.push(`${at}.rating is not a string or null`);
  if (!(t.score === null || (typeof t.score === "number" && t.score >= 0 && t.score <= 10))) {
    errors.push(`${at}.score is not a number from 0 to 10 or null`);
  }
  if (!Array.isArray(t.genres) || !t.genres.every(isStr)) errors.push(`${at}.genres is not a list of strings`);
  if (typeof t.under18 !== "boolean") errors.push(`${at}.under18 is not a boolean`);
  if (!isUrl(t.tmdbUrl)) errors.push(`${at}.tmdbUrl is not an https URL`);
  if (!isObj(t.providers)) return errors.push(`${at}.providers is not an object`);
  checkProviderList(t.providers.stream, `${at}.providers.stream`, errors);
  checkProviderList(t.providers.rentOrBuy, `${at}.providers.rentOrBuy`, errors);
  if (!(t.providers.link === null || isUrl(t.providers.link))) errors.push(`${at}.providers.link is not an https URL or null`);
}

// Returns a list of problems; an empty list means the data is good.
export function validateData(data, { minTitles = MIN_TITLES, maxAgeHours, now = new Date() } = {}) {
  const errors = [];
  if (!isObj(data)) return ["data is not a JSON object"];

  const generated = Date.parse(data.generatedAt);
  if (!isStr(data.generatedAt) || Number.isNaN(generated)) {
    errors.push("generatedAt is not a valid date");
  } else if (maxAgeHours !== undefined && now - generated > maxAgeHours * 3600_000) {
    errors.push(`generatedAt is ${data.generatedAt}, older than ${maxAgeHours} hours`);
  }
  if (data.region !== "US") errors.push(`region is ${JSON.stringify(data.region)}, expected "US"`);

  if (!Array.isArray(data.titles)) return [...errors, "titles is not an array"];
  if (data.titles.length < minTitles) {
    errors.push(`only ${data.titles.length} titles, expected at least ${minTitles}`);
  }
  data.titles.forEach((t, i) => checkTitle(t, i, errors));

  const keys = data.titles.filter(isObj).map((t) => `${t.type}/${t.id}`);
  const dupes = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
  if (dupes.length) errors.push(`duplicate titles: ${dupes.join(", ")}`);

  // If no title at all is on a streaming service, the provider data broke.
  if (data.titles.length && !data.titles.some((t) => t?.providers?.stream?.length)) {
    errors.push("no title has any streaming provider");
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ageAt = args.indexOf("--max-age-hours");
  let maxAgeHours;
  if (ageAt !== -1) {
    maxAgeHours = Number(args[ageAt + 1]);
    if (!(maxAgeHours > 0)) {
      console.error("--max-age-hours needs a positive number");
      process.exit(2);
    }
    args.splice(ageAt, 2);
  }
  const path = args[0] ?? fileURLToPath(new URL("../site/data.json", import.meta.url));

  let data;
  try {
    data = JSON.parse(await readFile(path, "utf8"));
  } catch (err) {
    console.error(`${path}: cannot read or parse: ${err.message}`);
    process.exit(1);
  }
  const errors = validateData(data, { maxAgeHours });
  if (errors.length) {
    console.error(`${path}: ${errors.length} problem(s):`);
    for (const e of errors.slice(0, 20)) console.error(`  - ${e}`);
    if (errors.length > 20) console.error(`  ... and ${errors.length - 20} more`);
    process.exit(1);
  }
  console.log(`${path}: valid, ${data.titles.length} titles, generated ${data.generatedAt}`);
}
