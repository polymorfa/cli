import process from 'node:process'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {npmPackageExists, waitFor} from './registry-wait.mjs'
import {registryEvidence, releaseRef, validateSdk} from './release-evidence.mjs'

const output = resolve(process.env.RELEASE_OUTPUT)
const provenance = JSON.parse(
  readFileSync(join(output, 'release-contract.json')),
)
const stableVersion = releaseRef(process.env.RELEASE_CHANNEL)
assert.equal(provenance.repository, 'polymorfa/cli')
assert.equal(provenance.sourceSha, process.env.GITHUB_SHA)
assert.equal(provenance.channel, process.env.RELEASE_CHANNEL)
validateSdk(provenance.sdk, provenance.sdkVersion, provenance.channel)
const version = provenance.packageVersion
if (stableVersion) assert.equal(version, stableVersion)
assert.match(version, /^\d+\.\d+\.\d+(?:-nightly\.\d{14})?$/)
const tarball = join(output, `polymorfa-cli-${version}.tgz`)
const integrity = `sha512-${createHash('sha512').update(readFileSync(tarball)).digest('base64')}`
assert.equal(
  integrity,
  JSON.parse(readFileSync(join(output, 'pack.json')))[0].integrity,
)
assert.deepEqual(
  JSON.parse(
    execFileSync(
      'tar',
      ['-xzOf', tarball, 'package/dist/release-contract.json'],
      {encoding: 'utf8'},
    ),
  ),
  provenance,
)
const packed = JSON.parse(
  execFileSync('tar', ['-xzOf', tarball, 'package/package.json'], {
    encoding: 'utf8',
  }),
)
assert.equal(packed.name, '@polymorfa/cli')
assert.equal(packed.version, version)
assert.equal(packed.dependencies['@polymorfa/sdk'], provenance.sdkVersion)
const sdk = await registryEvidence(
  '@polymorfa/sdk',
  provenance.sdkVersion,
  output,
)
assert.ok(sdk, `@polymorfa/sdk@${provenance.sdkVersion} is not on npm`)
assert.equal(sdk.integrity, provenance.sdkIntegrity)
assert.deepEqual(sdk.provenance, provenance.sdk)
const tag = provenance.channel === 'stable' ? 'latest' : 'nightly'
assert.ok(
  await npmPackageExists('@polymorfa/cli'),
  'Nothing was published. Trusted publishing cannot create @polymorfa/cli on npm; an owner must publish it once and add its trusted publisher.',
)
// A re-run finds the uploaded version here and resumes without a new upload.
let published = await registryEvidence('@polymorfa/cli', version, output)
if (!published) {
  execFileSync(
    'npm',
    ['publish', tarball, '--tag', tag, '--access', 'public', '--provenance'],
    {stdio: 'inherit'},
  )
  published = await waitFor(
    async () =>
      (await registryEvidence('@polymorfa/cli', version, output)) ?? undefined,
  )
}
assert.ok(
  published,
  `npm accepted @polymorfa/cli@${version} but does not serve it yet. Re-run this job to resume; it will not upload the version twice.`,
)
assert.equal(
  published.integrity,
  integrity,
  'Existing CLI package has different contents',
)
assert.ok(
  await waitFor(async () =>
    (await registryEvidence('@polymorfa/cli', tag, output))?.version === version
      ? true
      : undefined,
  ),
  `CLI ${tag} dist-tag requires repair before recording completion`,
)
const receipt = provenance.sdk.acceptance
const events = (receipt?.featureLinks ?? []).map((feature) => {
  const stage =
    provenance.channel === 'stable' ? 'stable_published' : 'nightly_published'
  const identity = {
    featureId: feature.id,
    deliveryLevel: 'cli',
    stage,
    sourceSha: receipt.sourceSha,
    apiVersion: receipt.apiVersion,
    packageVersions: {
      '@polymorfa/cli': version,
      '@polymorfa/sdk': provenance.sdkVersion,
    },
  }
  return {
    schemaVersion: 1,
    eventId: createHash('sha256')
      .update(JSON.stringify(identity))
      .digest('hex'),
    ...identity,
    notionUrl: feature.notionUrl,
    linearIssueIds: feature.linearIssueIds,
    trackingStatus: feature.trackingStatus,
    environment: receipt.environment,
    evidenceUrl: receipt.runUrl,
    occurredAt: new Date().toISOString(),
  }
})
writeFileSync(
  join(output, 'stage-events.json'),
  JSON.stringify(events, null, 2) + '\n',
)
