# Releasing

A release is a `v*` tag on `main`. The release workflow does the rest:

1. Checks that the tag matches the version in `package.json`.
2. Builds native binaries for macOS (Apple silicon and Intel) and Linux (x64 and arm64).
3. Creates the GitHub release, with notes from `git-cliff`.
4. Publishes `redline-tui` to npm with provenance.
5. Opens a pull request that updates `Formula/redline.rb` with the new checksums.

## One-time setup

Do these once, in the repository settings on GitHub:

- **npm token.** Create a granular access token on npmjs.com that can publish `redline-tui`. Save it as the `NPM_TOKEN` repository secret. Without it, the release still happens but npm is skipped, with a warning.
- **Pages.** Under Settings > Pages, set the source to "GitHub Actions". The site workflow deploys `site/` on every push to `main`.
- **Formula pull requests.** Under Settings > Actions > General, turn on "Allow GitHub Actions to create and approve pull requests".

A pull request opened with the workflow's own token doesn't start CI. Close and reopen it, or push to its branch, to run the checks before you merge it.

## Cut a release

Start from an up-to-date `main` with a clean tree:

```sh
npm version minor          # or patch, or major
git push --follow-tags
```

`npm version` bumps `package.json`, writes `src/version.ts`, regenerates `CHANGELOG.md`, commits, and tags. Pushing the tag starts the release workflow.

When it finishes:

1. Check the release page has four `.tar.gz` files and their `.sha256` files.
2. Check `npm view redline-tui version` shows the new version.
3. Merge the formula pull request, then run `brew upgrade redline` to try it.

## If something fails

- **Tag doesn't match `package.json`.** Delete the tag locally and on GitHub, fix the version, and tag again.
- **A binary build fails.** Fix it on `main` and cut a patch release. Don't move a published tag.
- **npm publish fails.** Rerun the `npm` job from the workflow run once the cause is fixed. npm refuses to publish the same version twice, so a version that did publish stays published.
