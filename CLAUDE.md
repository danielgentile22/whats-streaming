# What's Streaming

A static site of this week's trending movies and shows (from TMDB) and the US streaming services that carry them. A GitHub Action fetches fresh data daily at 11:00 UTC and on every push to main, then publishes `site/` to GitHub Pages. There is no server and no dependencies to install.

## Layout

- `scripts/fetch.mjs`: calls TMDB and writes `site/data.json`. Refuses to write if the result fails validation.
- `scripts/tmdb.mjs`: turns TMDB responses into the data.json shape. No network, so tests feed it fixtures.
- `scripts/validate-data.mjs`: the data.json shape check. Also a CLI.
- `scripts/check-html.mjs`: sanity check on `site/index.html` (document basics, local links, element ids the script uses, inline script syntax).
- `site/index.html`: the whole page. `site/data.json` is generated and gitignored.
- `test/`: `node --test` suite, fixtures in `test/fixtures/`.

## Run and check

- Node 22 (`.node-version`). `TMDB_TOKEN` goes in `.env` (see `.env.example`).
- `npm run dev`: fetch, then serve on http://localhost:8000.
- `scripts/check.sh`: the one entry point for checks. Unit tests, page sanity, and the data.json shape if a local one exists. No network. Ends with one PASS or FAIL line and exits non-zero on failure. `--fast` is the same set here.
- It runs on the Node pinned in `.node-version`, the version CI uses: if the `node` on PATH differs, it re-runs itself with `mise exec node@<pin>`, and if the pin isn't installed it fails and says to `mise install node@<pin>`. It never falls back to another version.

## Hook

`.githooks/pre-push` runs `scripts/check.sh --fast`. Activate once per clone:

```
git config core.hooksPath .githooks
```

Never bypass the hook with `--no-verify`. If it fails, fix the cause.

## Deploy gate

`.github/workflows/deploy.yml` runs `scripts/check.sh`, fetches, then validates the fresh data (and that it is under an hour old) before uploading anything. Any failure stops the run, so the last good deploy stays live and the run shows as failed. Keep that order when editing the workflow.

## Rules

- Commit straight to main and push. Stage by explicit path.
- When the data.json shape changes, update `scripts/validate-data.mjs`, its tests, and `site/index.html` together.
- Personal, non-commercial use only, per TMDB's API terms.
