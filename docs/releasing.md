# Releasing

Releases come from a release PR. On every push to `main`, `release-pr.yml` works out the next version from the Conventional Commits since the last tag (git-cliff, `[bump]` in `cliff.toml`) and keeps a `chore: version X` PR open with the new version, `src/version.ts` and `CHANGELOG.md`. Before 1.0, a breaking change bumps the minor version and anything else the patch.

Merging that PR is the go-ahead. The next run of `release-pr.yml` sees a version with no tag, tags it `vX`, and runs `release.yml`, which:

1. Checks that the tag matches the version in `package.json`.
2. Builds native binaries for macOS (Apple silicon and Intel) and Linux (x64 and arm64).
3. Creates the GitHub release, with notes from `git-cliff`.
4. Waits for Owen to approve the `release` environment.
5. Publishes `redline-tui` to npm with trusted publishing and provenance.
6. Pushes `Formula/redline.rb`, with the new checksums, to the [`odonckers/homebrew-tap`](https://github.com/odonckers/homebrew-tap) tap.

The `release` environment, its approval rule and the `TAP_DEPLOY_KEY` secret in it come from `odonckers/infra` (`services/github/releases/releases.tf`). Don't change them in repository settings.

## One-time setup

Do these once, in the repository settings on GitHub:

- **First npm publish.** npm can only trust a package that already exists. Until it does, the `npm` job skips with a warning. After the first release, publish that version by hand from its tag:

  ```sh
  git checkout v<version>
  npm ci
  npm login
  npm publish --access public
  ```

- **npm trusted publishing.** On npmjs.com, open `redline-tui` > Settings > Trusted publishing and add GitHub Actions: owner `odonckers`, repository `redline`, workflow `release-pr.yml`, environment `release`. npm checks the calling workflow, not `release.yml`. Then, under Publishing access, choose to require two-factor authentication and disallow tokens. No npm token is stored anywhere.
- **Pages.** Under Settings > Pages, set the source to "GitHub Actions". The site workflow deploys `site/` on every push to `main`.

## Cut a release

1. Open the `chore: version X` pull request. Check the version and the changelog in it.
2. Merge it. Don't tag by hand.

Approve the `release` deployment when the workflow asks (one review covers both the npm and Homebrew jobs). When it finishes:

1. Check the release page has four `.tar.gz` files and their `.sha256` files.
2. Check `npm view redline-tui version` shows the new version.
3. Run `brew update && brew upgrade redline` (or `brew install odonckers/tap/redline`) to try it.

## If something fails

- **Wrong version in the release PR.** Fix the commit types on `main` (or add a commit), and the PR updates itself. To force a version, edit `package.json`, `src/version.ts` and `CHANGELOG.md` on the `release-pr` branch before you merge.
- **The release run fails after tagging.** Rerun its failed jobs from the Actions tab. The tag stays.
- **A binary build fails.** Fix it on `main` and cut a patch release. Don't move a published tag.
- **npm publish fails.** Rerun the `npm` job from the workflow run once the cause is fixed. npm refuses to publish the same version twice, so a version that did publish stays published.
