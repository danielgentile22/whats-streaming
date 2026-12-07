import { test } from "node:test";
import assert from "node:assert/strict";
import { validateData } from "../scripts/validate-data.mjs";

function title(rank, overrides = {}) {
  return {
    rank,
    id: 1000 + rank,
    type: rank % 2 ? "movie" : "tv",
    title: `Title ${rank}`,
    year: "2025",
    overview: "Something happens.",
    poster: "https://image.tmdb.org/t/p/w342/x.jpg",
    rating: "PG",
    score: 7.1,
    genres: ["Drama"],
    under18: true,
    providers: {
      stream: [{ id: "netflix", name: "Netflix", logo: "https://image.tmdb.org/t/p/w92/n.png" }],
      rentOrBuy: [],
      link: null,
    },
    tmdbUrl: `https://www.themoviedb.org/movie/${1000 + rank}`,
    ...overrides,
  };
}

const good = () => ({
  generatedAt: "2026-12-07T11:00:00.000Z",
  region: "US",
  titles: Array.from({ length: 25 }, (_, i) => title(i + 1)),
});

test("accepts well-formed data", () => {
  assert.deepEqual(validateData(good()), []);
});

test("rejects empty and too-short title lists", () => {
  const empty = { ...good(), titles: [] };
  assert.match(validateData(empty).join("\n"), /only 0 titles/);
  const thin = { ...good(), titles: good().titles.slice(0, 5) };
  assert.match(validateData(thin).join("\n"), /only 5 titles/);
});

test("rejects non-objects and missing titles", () => {
  assert.deepEqual(validateData(null), ["data is not a JSON object"]);
  assert.match(validateData({ generatedAt: "2026-12-07T11:00:00Z", region: "US" }).join("\n"), /titles is not an array/);
});

test("rejects a bad timestamp, and stale data when an age limit is set", () => {
  assert.match(validateData({ ...good(), generatedAt: "yesterday" }).join("\n"), /generatedAt is not a valid date/);
  const now = new Date("2026-12-08T12:00:00Z");
  assert.match(validateData(good(), { maxAgeHours: 6, now }).join("\n"), /older than 6 hours/);
  assert.deepEqual(validateData(good(), { maxAgeHours: 48, now }), []);
});

test("rejects malformed titles with a pointer to the field", () => {
  const data = good();
  data.titles[3] = title(4, { type: "person", title: "", providers: { stream: "Netflix", rentOrBuy: [], link: null } });
  data.titles[7].rank = 99;
  const errors = validateData(data).join("\n");
  assert.match(errors, /titles\[3\]\.type/);
  assert.match(errors, /titles\[3\]\.title is missing/);
  assert.match(errors, /titles\[3\]\.providers\.stream is not an array/);
  assert.match(errors, /titles\[7\]\.rank is 99, expected 8/);
});

test("rejects duplicate titles", () => {
  const data = good();
  data.titles[1] = { ...data.titles[0], rank: 2 };
  assert.match(validateData(data).join("\n"), /duplicate titles: movie\/1001/);
});

test("rejects data where nothing is on a streaming service", () => {
  const data = good();
  for (const t of data.titles) t.providers.stream = [];
  assert.match(validateData(data).join("\n"), /no title has any streaming provider/);
});
