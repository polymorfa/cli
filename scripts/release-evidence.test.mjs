import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {
  contractPins,
  releaseRef,
  sdkReference,
  tagVersion,
  validateSdk,
  validateFeatureContractPins,
} from './release-evidence.mjs'
const sdk = {
  schemaVersion: 1,
  repository: 'polymorfa/sdks',
  sourceSha: 'a'.repeat(40),
  fingerprint: 'b'.repeat(64),
  channel: 'nightly',
  packageVersion: '0.1.0-nightly.20261004020000',
  acceptance: {
    schemaVersion: 1,
    repository: 'polymorfa/polymorfa',
    sourceSha: 'c'.repeat(40),
    apiVersion: '2026-09-22',
    environment: 'staging',
    result: 'passed',
    scenarios: [{result: 'passed'}],
    deployment: {commit: 'c'.repeat(40), status: 'finished'},
    runUrl: 'https://github.com/polymorfa/polymorfa/actions/runs/123',
    acceptedAt: '2026-10-04T02:00:00Z',
    contracts: {
      messaging: {
        sourcePath: 'apps/api/docs/openapi.json',
        sha256: 'd'.repeat(64),
      },
      platform: {
        sourcePath: 'apps/api/docs/openapi.management.json',
        sha256: 'e'.repeat(64),
      },
    },
  },
}
test('CLI pins an exact SDK with the matching environment acceptance', () => {
  assert.equal(validateSdk(sdk, sdk.packageVersion, 'nightly'), sdk)
  assert.throws(() => validateSdk(sdk, '0.1.0-dev.1', 'nightly'))
  assert.throws(() => validateSdk(sdk, sdk.packageVersion, 'stable'))
  const production = {
    ...sdk,
    channel: 'stable',
    packageVersion: '0.1.0',
    acceptance: {...sdk.acceptance, environment: 'production'},
  }
  assert.equal(validateSdk(production, '0.1.0', 'stable'), production)
  assert.throws(() =>
    validateSdk({...production, acceptance: sdk.acceptance}, '0.1.0', 'stable'),
  )
})
test('an SDK without a receipt is accepted as a nightly or as 0.1.0 only', () => {
  const {repository, sourceSha, apiVersion, contracts} = sdk.acceptance
  const unverified = {
    ...sdk,
    acceptance: null,
    unverified: {
      apiAcceptance: 'not-verified',
      apiSource: {repository, sourceSha, apiVersion, contracts},
    },
  }
  validateSdk(unverified, unverified.packageVersion, 'nightly')
  const stable = (packageVersion) => ({
    ...unverified,
    channel: 'stable',
    packageVersion,
  })
  validateSdk(stable('0.1.0'), '0.1.0', 'stable')
  for (const version of ['0.1.1', '0.2.0'])
    assert.throws(
      () => validateSdk(stable(version), version, 'stable'),
      /no production API acceptance/,
    )
  assert.throws(() =>
    validateSdk(
      {...unverified, unverified: undefined},
      unverified.packageVersion,
      'nightly',
    ),
  )
  assert.throws(() =>
    validateSdk(
      {...unverified, acceptance: sdk.acceptance},
      unverified.packageVersion,
      'nightly',
    ),
  )
  const pin = {
    repository,
    sourceCommit: sourceSha,
    releaseStatus: 'published',
    contracts,
  }
  validateFeatureContractPins(unverified, contractPins(pin))
  assert.throws(() =>
    validateFeatureContractPins(
      unverified,
      contractPins({...pin, sourceCommit: 'f'.repeat(40)}),
    ),
  )
})
test('an installed SDK or healthy API without native route acceptance is insufficient', () => {
  for (const delta of [
    {result: 'failed'},
    {scenarios: []},
    {deployment: {commit: 'f'.repeat(40), status: 'finished'}},
    {contracts: {}},
  ])
    assert.throws(() =>
      validateSdk(
        {...sdk, acceptance: {...sdk.acceptance, ...delta}},
        sdk.packageVersion,
        'nightly',
      ),
    )
})

test('capability commands cannot publish against unrelated SDK acceptance', () => {
  const pin = {
    repository: sdk.acceptance.repository,
    family: 'messaging',
    published: true,
    sourceCommit: sdk.acceptance.sourceSha,
    sourcePath: sdk.acceptance.contracts.messaging.sourcePath,
    sourceSha256: sdk.acceptance.contracts.messaging.sha256,
  }
  validateFeatureContractPins(sdk, [pin])
  for (const delta of [
    {family: 'platform'},
    {family: undefined},
    {published: false},
    {sourceCommit: 'f'.repeat(40)},
    {sourceSha256: sdk.acceptance.contracts.platform.sha256},
    {sourcePath: sdk.acceptance.contracts.platform.sourcePath},
  ])
    assert.throws(() => validateFeatureContractPins(sdk, [{...pin, ...delta}]))
})

test('the source pin gates both API descriptions and the stable SDK version', () => {
  const pin = {
    repository: sdk.acceptance.repository,
    sourceCommit: sdk.acceptance.sourceSha,
    releaseStatus: 'published',
    contracts: sdk.acceptance.contracts,
    sdk: {publishedVersion: '0.1.0'},
  }
  validateFeatureContractPins(sdk, contractPins(pin))
  for (const delta of [
    {releaseStatus: 'source-only'},
    {sourceCommit: 'f'.repeat(40)},
    {
      contracts: {
        ...pin.contracts,
        platform: {...pin.contracts.platform, sha256: 'f'.repeat(64)},
      },
    },
  ])
    assert.throws(() =>
      validateFeatureContractPins(sdk, contractPins({...pin, ...delta})),
    )

  assert.equal(sdkReference(pin, 'stable'), '0.1.0')
  assert.equal(sdkReference(pin, 'nightly'), 'nightly')
  for (const channel of ['stable', 'nightly'])
    assert.throws(
      () => sdkReference({...pin, releaseStatus: 'source-only'}, channel),
      /unpublished SDK/,
    )
  for (const publishedVersion of [null, '0.1.0-dev.1'])
    assert.throws(
      () => sdkReference({...pin, sdk: {publishedVersion}}, 'stable'),
      /needs a stable SDK/,
    )
})

test('a version tag on a merged commit releases stable, and main releases nightly', () => {
  assert.equal(tagVersion('refs/tags/v1.20.3'), '1.20.3')
  for (const ref of [
    undefined,
    'refs/heads/main',
    'refs/heads/v0.1.0',
    'refs/tags/0.1.0',
    'refs/tags/v0.1.0-nightly.20261214000000',
  ])
    assert.equal(tagVersion(ref), undefined)

  const parent = join(homedir(), '.polymorfa-agent-work/cli-release-tests')
  mkdirSync(parent, {recursive: true})
  const dir = mkdtempSync(join(parent, 'ref-'))
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=CLI test',
        '-c',
        'user.email=cli@example.invalid',
      ].concat(args),
      {cwd: dir, encoding: 'utf8', stdio: 'pipe'},
    ).trim()
  git('init', '-q', '-b', 'main')
  git('commit', '--allow-empty', '-qm', 'Merged')
  const merged = git('rev-parse', 'HEAD')
  git('update-ref', 'refs/remotes/origin/main', merged)
  const run = (channel, GITHUB_REF, GITHUB_SHA = merged) =>
    releaseRef(channel, {GITHUB_REF, GITHUB_SHA}, dir)
  assert.equal(run('stable', 'refs/tags/v0.1.0'), '0.1.0')
  assert.equal(run('nightly', 'refs/heads/main'), undefined)
  assert.throws(() => run('stable', 'refs/heads/main'), /needs a tag/)
  assert.throws(() => run('nightly', 'refs/tags/v0.1.0'), /only from main/)
  assert.throws(
    () => run('stable', 'refs/tags/v0.1.0', 'b'.repeat(40)),
    /differs from the workflow commit/,
  )
  git('commit', '--allow-empty', '-qm', 'Unmerged')
  assert.throws(
    () => run('stable', 'refs/tags/v0.1.0', git('rev-parse', 'HEAD')),
    /must be merged/,
  )
})
