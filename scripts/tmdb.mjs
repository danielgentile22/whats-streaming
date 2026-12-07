// Turns TMDB API responses into the shape site/data.json uses.
// No network here: callers pass in functions that fetch from TMDB, so tests
// can feed it fixtures instead.

export const REGION = "US";
export const IMAGE_BASE = "https://image.tmdb.org/t/p";

const UNDER_18_RATINGS = new Set([
  "G", "PG", "PG-13",
  "TV-Y", "TV-Y7", "TV-Y7-FV", "TV-G", "TV-PG", "TV-14",
]);
const FAMILY_GENRES = new Set([10751, 10762]); // Family, Kids

export function usRating(type, details) {
  if (type === "tv") {
    const us = details.content_ratings?.results.find((r) => r.iso_3166_1 === REGION);
    return us?.rating || null;
  }
  const us = details.release_dates?.results.find((r) => r.iso_3166_1 === REGION);
  const rated = (us?.release_dates ?? []).filter((d) => d.certification);
  // Prefer the theatrical release (type 3) rating when there are several.
  const pick = rated.find((d) => d.type === 3) ?? rated[0];
  return pick?.certification || null;
}

// TMDB lists every way to get a service separately ("Netflix Standard with Ads",
// "Paramount+ Amazon Channel", ...). Collapse those into the service itself.
export function serviceName(raw) {
  return raw
    .replace(/ (Amazon|Apple TV|Roku Premium) Channel$/i, "")
    .replace(/ (Standard |Free )?with Ads$/i, "")
    .replace(/ Plus\b/g, "+")
    .replace(/ (Premium\+?|Essential)$/i, "")
    .replace(/^Plex Channel$/, "Plex");
}

export function providers(details) {
  const us = details["watch/providers"]?.results?.[REGION] ?? {};
  const toList = (entries = []) =>
    [...entries]
      .sort((a, b) => a.display_priority - b.display_priority)
      .map((p) => {
        const name = serviceName(p.provider_name);
        return { id: name.toLowerCase(), name, logo: `${IMAGE_BASE}/w92${p.logo_path}` };
      });
  const dedupe = (list) => {
    const seen = new Set();
    return list.filter((p) => !seen.has(p.id) && seen.add(p.id));
  };
  return {
    stream: dedupe([...toList(us.flatrate), ...toList(us.free), ...toList(us.ads)]),
    rentOrBuy: dedupe([...toList(us.rent), ...toList(us.buy)]),
    link: us.link ?? null,
  };
}

// The path to request for one title's details, with everything toTitle needs.
export function detailsPath(item) {
  const extra = item.media_type === "tv" ? "content_ratings" : "release_dates";
  return `/${item.media_type}/${item.id}?append_to_response=watch/providers,${extra}`;
}

export function toTitle(item, rank, details) {
  const type = item.media_type;
  const rating = usRating(type, details);
  const genreIds = details.genres.map((g) => g.id);
  const date = type === "tv" ? details.first_air_date : details.release_date;

  return {
    rank,
    id: item.id,
    type,
    title: type === "tv" ? details.name : details.title,
    year: date ? date.slice(0, 4) : null,
    overview: details.overview,
    poster: details.poster_path ? `${IMAGE_BASE}/w342${details.poster_path}` : null,
    rating,
    score: details.vote_average ? Math.round(details.vote_average * 10) / 10 : null,
    genres: details.genres.map((g) => g.name),
    under18: rating
      ? UNDER_18_RATINGS.has(rating)
      : genreIds.some((id) => FAMILY_GENRES.has(id)),
    providers: providers(details),
    tmdbUrl: `https://www.themoviedb.org/${type}/${item.id}`,
  };
}

// Keeps movies and shows only, in trending order. Rankings can shift between
// page requests, so the same title may come back twice; the first one wins.
export function collectTrending(pages) {
  const trending = new Map();
  for (const { results } of pages) {
    for (const r of results) {
      const key = `${r.media_type}/${r.id}`;
      if ((r.media_type === "movie" || r.media_type === "tv") && !trending.has(key)) trending.set(key, r);
    }
  }
  return [...trending.values()];
}

// Builds the whole data.json object. `get(path)` returns parsed TMDB JSON.
export async function buildData({ get, pages, now = new Date(), batchSize = 10 }) {
  const trendingPages = [];
  for (let page = 1; page <= pages; page++) {
    trendingPages.push(await get(`/trending/all/week?page=${page}`));
  }
  const items = collectTrending(trendingPages);

  // Small batches stay well under TMDB's rate limit.
  const titles = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    titles.push(...(await Promise.all(
      batch.map(async (item, j) => toTitle(item, i + j + 1, await get(detailsPath(item)))),
    )));
  }
  return { generatedAt: now.toISOString(), region: REGION, titles };
}
