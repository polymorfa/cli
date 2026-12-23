import {Buffer} from 'node:buffer'
import process from 'node:process'
import {URL} from 'node:url'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {npmDocument, waitFor} from './registry-wait.mjs'

const {fetch, AbortSignal} = globalThis

/** The SDK version released before production existed. See RELEASING.md. */
export const unverifiedStableSdks = Object.freeze(['0.1.0'])

/** The stable version named by a release tag ref, or undefined for another ref. */
export const tagVersion = (ref) =>
  /^refs\/tags\/v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(
    ref ?? '',
  )?.[1]

/**
 * Requires a merged commit and the ref that matches the channel: a version tag
 * for stable, main for nightly. Returns the tagged version for stable.
 */
export function releaseRef(channel, env = process.env, cwd = process.cwd()) {
  assert.ok(['nightly', 'stable'].includes(channel))
  const version = tagVersion(env.GITHUB_REF)
  if (channel === 'stable')
    assert.ok(version, 'A stable release needs a tag such as v0.2.0')
  else
    assert.equal(
      env.GITHUB_REF,
      'refs/heads/main',
      'Nightly releases run only from main',
    )
  const git = (...args) =>
    execFileSync('git', args, {cwd, encoding: 'utf8', stdio: 'pipe'}).trim()
  const sha = git('rev-parse', 'HEAD')
  assert.equal(sha, env.GITHUB_SHA, 'Checkout differs from the workflow commit')
  try {
    git('merge-base', '--is-ancestor', sha, 'origin/main')
  } catch {
    throw new Error('A release commit must be merged into main')
  }
  return version
}

/**
 * The API contract an SDK was built for: from its acceptance receipt, or from
 * its unverified record when no deployment had accepted the contract.
 */
export function sdkContract(provenance) {
  return provenance.acceptance ?? provenance.unverified.apiSource
}

function validateUnverified(provenance, version, channel) {
  assert.equal(provenance.unverified?.apiAcceptance, 'not-verified')
  if (channel === 'stable')
    assert.ok(
      unverifiedStableSdks.includes(version),
      `@polymorfa/sdk@${version} has no production API acceptance`,
    )
}

function validateReceipt(receipt, channel) {
  assert.equal(receipt.schemaVersion, 1)
  assert.equal(
    receipt.environment,
    channel === 'stable' ? 'production' : 'staging',
  )
  assert.equal(receipt.result, 'passed')
  assert.ok(
    receipt.scenarios?.length &&
      receipt.scenarios.every((s) => s.result === 'passed'),
  )
  assert.equal(receipt.deployment?.commit, receipt.sourceSha)
  assert.equal(receipt.deployment?.status, 'finished')
  assert.match(
    receipt.runUrl,
    /^https:\/\/github\.com\/polymorfa\/polymorfa\/actions\/runs\/\d+$/,
  )
  assert.ok(Number.isFinite(Date.parse(receipt.acceptedAt)))
}

export function validateSdk(provenance, version, channel) {
  assert.equal(provenance.schemaVersion, 1)
  assert.equal(provenance.repository, 'polymorfa/sdks')
  assert.match(provenance.sourceSha, /^[a-f0-9]{40}$/)
  assert.match(provenance.fingerprint, /^[a-f0-9]{64}$/)
  assert.equal(provenance.packageVersion, version)
  assert.equal(provenance.channel, channel)
  assert.match(
    version,
    channel === 'stable'
      ? /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
      : /^\d+\.\d+\.\d+-nightly\.\d{14}$/,
  )
  if (provenance.acceptance === null)
    validateUnverified(provenance, version, channel)
  else {
    assert.equal(provenance.unverified, undefined)
    validateReceipt(provenance.acceptance, channel)
  }
  const contract = sdkContract(provenance)
  assert.equal(contract.repository, 'polymorfa/polymorfa')
  assert.match(contract.sourceSha, /^[a-f0-9]{40}$/)
  assert.match(contract.apiVersion, /^\d{4}-\d{2}-\d{2}$/)
  assert.deepEqual(Object.keys(contract.contracts).sort(), [
    'messaging',
    'platform',
  ])
  for (const [name, spec] of Object.entries(contract.contracts)) {
    assert.equal(
      spec.sourcePath,
      name === 'messaging'
        ? 'apps/api/docs/openapi.json'
        : 'apps/api/docs/openapi.management.json',
    )
    assert.match(spec.sha256, /^[a-f0-9]{64}$/)
  }
  return provenance
}
export function validateFeatureContractPins(provenance, pins) {
  const contract = sdkContract(provenance)
  for (const pin of pins) {
    assert.equal(
      pin.repository,
      contract.repository,
      'Feature contract repository mismatch',
    )
    assert.ok(
      ['messaging', 'platform'].includes(pin.family),
      'Feature contract family is required',
    )
    assert.notEqual(
      pin.published,
      false,
      'Feature contract is held from publication',
    )
    assert.equal(
      pin.sourceCommit,
      contract.sourceSha,
      'Feature contract source is not accepted',
    )
    assert.equal(
      pin.sourcePath,
      contract.contracts[pin.family]?.sourcePath,
      'Feature contract source path mismatch',
    )
    assert.equal(
      pin.sourceSha256,
      contract.contracts[pin.family]?.sha256,
      'Feature contract hash mismatch',
    )
  }
}

/** Contract pins, one per API description, that this source was built for. */
export function contractPins(pin) {
  return ['messaging', 'platform'].map((family) => ({
    repository: pin.repository,
    family,
    published: pin.releaseStatus === 'published',
    sourceCommit: pin.sourceCommit,
    sourcePath: pin.contracts[family].sourcePath,
    sourceSha256: pin.contracts[family].sha256,
  }))
}

/**
 * The SDK reference a channel may build on. Stable uses the exact SDK version
 * this source was tested with; nightly follows the SDK `nightly` tag.
 */
export function sdkReference(pin, channel) {
  assert.equal(
    pin.releaseStatus,
    'published',
    'This source still pins an unpublished SDK. Publish @polymorfa/sdk, then run npm run release:pin-sdk',
  )
  if (channel === 'nightly') return 'nightly'
  assert.match(
    pin.sdk.publishedVersion ?? '',
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
    'A stable CLI needs a stable SDK. Run npm run release:pin-sdk with its version',
  )
  return pin.sdk.publishedVersion
}

export async function registryEvidence(name, tag, output) {
  assert.ok(['@polymorfa/sdk', '@polymorfa/cli'].includes(name))
  const pkg = await npmDocument(
    `${encodeURIComponent(name)}/${encodeURIComponent(tag)}`,
  )
  if (pkg === undefined) return null
  const url = new URL(pkg.dist.tarball)
  assert.equal(url.origin, 'https://registry.npmjs.org')
  assert.ok(!url.username && !url.password && !url.search && !url.hash)
  // npm can serve the metadata before the tarball.
  const tar = await waitFor(
    async () => {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(30_000),
        redirect: 'error',
      })
      return response.status === 200 ? response : undefined
    },
    {timeoutMs: 60_000, intervalMs: 5_000},
  )
  assert.ok(tar, `npm does not serve the ${name}@${pkg.version} tarball yet`)
  const bytes = Buffer.from(await tar.arrayBuffer())
  assert.ok(bytes.length < 32 * 1024 * 1024)
  assert.equal(
    `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
    pkg.dist.integrity,
  )
  const archive = join(
    output,
    name === '@polymorfa/sdk' ? 'accepted-sdk.tgz' : 'published-cli.tgz',
  )
  writeFileSync(archive, bytes, {mode: 0o600})
  const entries = execFileSync('tar', ['-tzf', archive], {
    encoding: 'utf8',
  }).split('\n')
  const provenance = entries.includes('package/dist/release-contract.json')
    ? JSON.parse(
        execFileSync(
          'tar',
          ['-xzOf', archive, 'package/dist/release-contract.json'],
          {encoding: 'utf8', maxBuffer: 2 * 1024 * 1024},
        ),
      )
    : null
  if (provenance) assert.equal(provenance.packageVersion, pkg.version)
  return {version: pkg.version, integrity: pkg.dist.integrity, provenance}
}
