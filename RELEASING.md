# Releasing the CLI

`main` is the only branch, and every release is built from it with
`.github/workflows/publish.yml`. npm trusts that file name, so do not rename it.
There is no `dev` or `preview` channel.

| Channel   | Trigger                    | Version                     | npm tag   | GitHub environment |
| --------- | -------------------------- | --------------------------- | --------- | ------------------ |
| `nightly` | 02:30 UTC, or a manual run | `x.y.z-nightly.<timestamp>` | `nightly` | `npm-nightly`      |
| `stable`  | Pushing the tag `vx.y.z`   | `x.y.z`                     | `latest`  | `npm-stable`       |

The SDK publishes first. A release uses one exact `@polymorfa/sdk` version from
npm and stops when any of these fails:

- `contracts/connections.json` still pins unpublished SDK source.
- The SDK version is not on npm. Stable needs the exact `publishedVersion` in
  that file. Nightly uses the SDK `nightly` tag.
- The SDK package has no release record. A stable SDK also needs a production API
  acceptance receipt. The one exception is `0.1.0`, which the owner released
  before production existed.
- The SDK's API commit or either API description differs from the pin.
- `npm run verify` fails, or the packed CLI reports other versions after a clean
  install.

The package contains `dist/release-contract.json`, which records the CLI, SDK
and API revisions.

## Before the first release

An npm owner sets up trusted publishing for `@polymorfa/cli` once for each
environment: repository `polymorfa/cli`, workflow `publish.yml`,
environment `npm-nightly`, and the same with `npm-stable`. The workflow uses
`NPM_TOKEN` only when that secret exists. In GitHub, `npm-nightly` allows only
`main` and `npm-stable` allows only `v*` tags. Anyone who can push a `v*` tag can
release.

## Release a stable version

1. Publish the matching stable `@polymorfa/sdk` from its repository.
2. On a branch, run `npm run release:pin-sdk -- 0.1.0` with the SDK version.
   This updates `package.json`, the lockfile and `contracts/connections.json`.
3. Check that `package.json` has the CLI version you want, with or without a
   `-dev` suffix. Update `CHANGELOG.md`, run `npm run docs:reference` and
   `npm run verify`, and merge to `main`.
4. Tag the merged commit and push the tag. This starts the release, and nobody
   has to approve it, so push a tag only when the release is meant to go out:

   ```shell
   git fetch origin
   git tag -a v0.2.0 origin/main -m "v0.2.0"
   git push origin v0.2.0
   ```

   The workflow stops before publishing when the commit is not in `main` or the
   tag differs from `package.json`. Do not move or reuse a tag.

5. Check `npm view @polymorfa/cli dist-tags`, install the package in an empty
   directory, and run the install script.
6. Raise the version in `package.json`, so later nightlies sort after the
   release.

npm can take minutes to serve an upload. The job waits up to 10 minutes. If it
still fails there, re-run the failed job: it finds the uploaded version, compares
its contents and continues without a second upload. Never reuse a version for
different contents.

## The standalone program and install script

`scripts/build-standalone.mjs` compiles the CLI into one program with Bun, for
the computer that runs it. A stable release compiles the accepted npm package on
Linux and macOS, x64 and arm64, and runs `scripts/standalone.test.mjs` against
each program. If one fails, nothing is published. After npm has the version, the
workflow creates the GitHub release `v<version>` with the programs and their
checksums. Nightly versions are on npm only.

`install.sh` runs from `main`, so a merged change reaches people at once. It
installs the newest GitHub release and needs no change for a new version.

The program runs on Bun and the npm package runs on Node.js, so test a change to
networking, signals or output in both. Bun reads `.env` and `bunfig.toml` from
the current folder by default. The build turns that off, because a downloaded
project could otherwise redirect a credential. To update Bun, change the version
in the build script and both workflows.

```shell
npm run build && npm run build:standalone && npm run test:standalone
bash scripts/install.test.sh .standalone/bin
```

## Build against unpublished SDK source

While `contracts/connections.json` has `releaseStatus` `source-only`, CI checks
out the pinned SDK commit, compares its API descriptions with the pin, builds it
and installs it before `npm run verify`. Locally:

```shell
git clone https://github.com/polymorfa/sdks .sdk-source/repo
git -C .sdk-source/repo checkout "$(node -p "require('./contracts/connections.json').sdk.sourceCommit")"
(cd .sdk-source/repo && npm ci --ignore-scripts)
npm run ci:sdk-source -- --sdk-root .sdk-source/repo
```

A source build never replaces a publication check.

## Roll back

Move the npm tag to a version that worked, with an authorized npm owner account:
`npm dist-tag add @polymorfa/cli@<version> latest`. Published versions cannot be
replaced. Also mark the older GitHub release as the latest, because the install
script uses it: `gh release edit v<version> --latest`.
