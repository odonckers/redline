# Releasing

There is no release pull request: the release commit goes straight to `main`. Run the Release workflow (`release.yml`) by hand from `main`, and approve the `release` environment. That approval is the go-ahead. The first job:

1. Works out the version, unless you gave one: git-cliff reads the Conventional Commits since the last tag (`[bump]` in `cliff.toml`). Before 1.0, a breaking change bumps the minor version and anything else the patch.
2. Runs `npm version`, which also writes `src/version.ts` and `CHANGELOG.md`.
3. Commits that to `main` as `chore(release): vX`, tags `vX`, and pushes both with the `RELEASE_DEPLOY_KEY` deploy key, the only key `main`'s rules let through.

The rest of the run works from that tag:

1. Builds native binaries for macOS (Apple silicon and Intel) and Linux (x64 and arm64).
2. Creates the GitHub release, with notes from `git-cliff`.
3. Waits for Owen to approve the `release` environment again.
4. Publishes `redline-tui` to npm with trusted publishing and provenance.
5. Pushes `Formula/redline.rb`, with the new checksums, to the [`odonckers/homebrew-tap`](https://github.com/odonckers/homebrew-tap) tap.

The `release` environment, its approval rule and the `RELEASE_DEPLOY_KEY` and `TAP_DEPLOY_KEY` secrets in it come from `odonckers/infra` (`services/github/releases/releases.tf`). Don't change them in repository settings.

## One-time setup

Do these once, in the repository settings on GitHub:

- **First npm publish.** npm can only trust a package that already exists. Until it does, the `npm` job skips with a warning. After the first release, publish that version by hand from its tag:

  ```sh
  git checkout v<version>
  npm ci
  npm login
  npm publish --access public
  ```

- **npm trusted publishing.** On npmjs.com, open `redline-tui` > Settings > Trusted publishing and add GitHub Actions: owner `odonckers`, repository `redline`, workflow `release.yml`, environment `release`. Then, under Publishing access, choose to require two-factor authentication and disallow tokens. No npm token is stored anywhere.
- **Pages.** Under Settings > Pages, set the source to "GitHub Actions". The site workflow deploys `site/` on every push to `main`.

## Cut a release

1. Open Actions > Release > Run workflow, on `main`. Leave the version empty, or type one to force it.
2. Approve the `release` deployment. The run commits and tags the version on `main`. Don't tag by hand.

Approve the `release` deployment again when the workflow asks (one review covers both the npm and Homebrew jobs). When it finishes:

1. Check the release page has four `.tar.gz` files and their `.sha256` files.
2. Check `npm view redline-tui version` shows the new version.
3. Run `brew update && brew upgrade redline` (or `brew install odonckers/tap/redline`) to try it.

## If something fails

- **Wrong version.** git-cliff picks the version after you approve, so to choose it, type it when you start the run. Once a version is tagged, leave it and release the next one.
- **The release run fails after tagging.** Rerun its failed jobs from the Actions tab. The tag stays.
- **A binary build fails.** Fix it on `main` and cut a patch release. Don't move a published tag.
- **npm publish fails.** Rerun the `npm` job from the workflow run once the cause is fixed. npm refuses to publish the same version twice, so a version that did publish stays published.
