import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildData, collectTrending, serviceName, usRating } from "../scripts/tmdb.mjs";

const fixture = JSON.parse(await readFile(new URL("fixtures/tmdb.json", import.meta.url), "utf8"));

// Stands in for the TMDB API. Fails on any path the fixture doesn't cover,
// so a change in which endpoints get called shows up here.
async function get(path) {
  if (!(path in fixture)) throw new Error(`no fixture for ${path}`);
  return structuredClone(fixture[path]);
}

const now = new Date("2026-12-07T11:00:00Z");
const data = await buildData({ get, pages: 2, now, batchSize: 2 });
const byKey = Object.fromEntries(data.titles.map((t) => [`${t.type}/${t.id}`, t]));

test("top level has timestamp, region and titles", () => {
  assert.equal(data.generatedAt, "2026-12-07T11:00:00.000Z");
  assert.equal(data.region, "US");
  assert.equal(data.titles.length, 4);
});

test("keeps movies and shows only, deduped, in trending order, ranked from 1", () => {
  assert.deepEqual(
    data.titles.map((t) => [t.rank, `${t.type}/${t.id}`]),
    [[1, "movie/101"], [2, "tv/202"], [3, "movie/303"], [4, "tv/101"]],
  );
});

test("collectTrending keeps the first copy of a repeated title", () => {
  const items = collectTrending([
    { results: [{ id: 1, media_type: "tv", name: "first" }] },
    { results: [{ id: 1, media_type: "tv", name: "second" }] },
  ]);
  assert.deepEqual(items.map((i) => i.name), ["first"]);
});

test("movie: theatrical US rating, year, score, poster, links", () => {
  const t = byKey["movie/101"];
  assert.equal(t.title, "Harbor Lights");
  assert.equal(t.rating, "R");
  assert.equal(t.under18, false);
  assert.equal(t.year, "2025");
  assert.equal(t.score, 7.5);
  assert.equal(t.poster, "https://image.tmdb.org/t/p/w342/harbor.jpg");
  assert.equal(t.tmdbUrl, "https://www.themoviedb.org/movie/101");
  assert.deepEqual(t.genres, ["Drama"]);
});

test("movie: providers collapse into services, sorted by priority, no repeats", () => {
  const p = byKey["movie/101"].providers;
  assert.deepEqual(p.stream.map((s) => s.name), ["Netflix", "Paramount+"]);
  assert.deepEqual(p.stream[0], { id: "netflix", name: "Netflix", logo: "https://image.tmdb.org/t/p/w92/nf.png" });
  assert.deepEqual(p.rentOrBuy.map((s) => s.name), ["Apple TV Store", "Amazon Video"]);
  assert.equal(p.link, "https://www.themoviedb.org/movie/101/watch?locale=US");
});

test("show: US content rating marks it under 18; free services count as streaming", () => {
  const t = byKey["tv/202"];
  assert.equal(t.title, "The Quiet Valley");
  assert.equal(t.rating, "TV-14");
  assert.equal(t.under18, true);
  assert.equal(t.poster, null);
  assert.equal(t.score, null);
  assert.deepEqual(t.providers.stream.map((s) => s.name), ["Plex"]);
  assert.deepEqual(t.providers.rentOrBuy, []);
});

test("unrated title falls back to the Family genre; missing data becomes null or empty", () => {
  const t = byKey["movie/303"];
  assert.equal(t.rating, null);
  assert.equal(t.under18, true);
  assert.equal(t.year, null);
  assert.deepEqual(t.providers, { stream: [], rentOrBuy: [], link: null });
});

test("a show can share an id with a movie", () => {
  assert.equal(byKey["tv/101"].rating, "TV-MA");
  assert.equal(byKey["tv/101"].under18, false);
});

test("serviceName strips channel and plan suffixes", () => {
  assert.equal(serviceName("Netflix Standard with Ads"), "Netflix");
  assert.equal(serviceName("Peacock Premium Plus"), "Peacock");
  assert.equal(serviceName("Paramount Plus Essential"), "Paramount+");
  assert.equal(serviceName("Starz Apple TV Channel"), "Starz");
  assert.equal(serviceName("Plex Channel"), "Plex");
  assert.equal(serviceName("Hulu"), "Hulu");
});

test("usRating falls back to any rated US release when there is no theatrical one", () => {
  const details = { release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ certification: "PG", type: 4 }] }] } };
  assert.equal(usRating("movie", details), "PG");
  assert.equal(usRating("tv", { content_ratings: { results: [] } }), null);
});

test("a TMDB error fails the whole build", async () => {
  const failing = async (path) => {
    if (path.startsWith("/tv/202")) throw new Error("TMDB 500");
    return get(path);
  };
  await assert.rejects(buildData({ get: failing, pages: 2, now }), /TMDB 500/);
});

test("what the transform builds passes the data.json validator", async () => {
  const { validateData } = await import("../scripts/validate-data.mjs");
  assert.deepEqual(validateData(data, { minTitles: 1 }), []);
});
