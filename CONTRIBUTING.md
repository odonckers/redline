# Contributing to Redline

## The short version

Bug fixes are welcome as pull requests. For a feature, open an issue first so
we can agree on it before you build it. Redline stays small on purpose: it
asks trackers for as little as it can and keeps the keys consistent, and some
good ideas don't fit that.

## Ways to help without code

- Report bugs with the issue form. Say which terminal you use: terminal apps
  break in terminal-specific ways.
- Fix or clarify the docs in `docs/` and `site/content/`.
- Try Redline against your tracker's version and tell us what breaks.
- Answer questions in Discussions, or confirm open bug reports.

## Set up

You need Node.js 24 or later. The native build also needs clang (Linux) or
the Xcode Command Line Tools (macOS).

```sh
git clone https://github.com/odonckers/redline.git
cd redline
npm install
npm test
```

Run it against a tracker straight from the source:

```sh
REDLINE_URL=https://redmine.example.com REDLINE_TOKEN=<your key> npm start
```

### A Redmine to test against

`dev/redmine` runs a throwaway Redmine in Docker with seeded projects and
issues. It prints a regular user's API key on its last line.

```sh
docker compose -f dev/redmine/compose.yaml up -d
dev/redmine/seed.sh
REDLINE_URL=http://localhost:3000 REDLINE_TOKEN=<the printed key> npm start
```

The live tests run against it too:

```sh
REDLINE_TEST_URL=http://localhost:3000 REDLINE_TEST_KEY=<the key> node --test test/live.test.ts
```

Set `REDMINE_VERSION=6.1` before `docker compose` to try the oldest Redmine
Redline supports.

### Checks

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Type-checks `src/` and `test/` |
| `npm test` | Unit tests and TUI tests (no network) |
| `npm run build` | Builds the npm package into `dist/` |
| `npm run build:native` | Builds the native binary into `bin/redline` with scriptc |

The native build compiles a subset of TypeScript. If you change what the app
imports or use a new language feature, run `npm run build:native` and try
`bin/redline` before you open the pull request.

## How the code fits together

Read [docs/design.md](docs/design.md) first. In short: providers turn queries
into requests and replies into the shared model, and `src/core` owns paging,
caching and pacing. Never send a request from the TUI directly.

## Commits and pull requests

- Write commit messages and pull request titles as lowercase
  [Conventional Commits](https://www.conventionalcommits.org/), for example
  `fix(query): read relative dates in UTC`. Pull requests are squash-merged,
  so the title becomes the commit on `main`.
- Don't edit `CHANGELOG.md`. `npm version` writes it from the commits.
- Fill in the pull request template: tests pass, a screenshot for anything
  the TUI shows differently, and the issue it closes.

## Changes written with AI tools

They're welcome, on the same terms as any other change: you understand every
line, you ran it, and you tested it. Pull requests that weren't run get
closed.

## Maintainer time

Redline is maintained in spare time. Replies can take a week or two. A
clear, small pull request is the fastest to merge.

## Code of conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
