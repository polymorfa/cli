// After @polymorfa/sdk is published, bind this source to that exact version:
//   npm run release:pin-sdk -- 0.1.0
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {log} from 'node:console'
import {readFileSync, writeFileSync} from 'node:fs'
import process from 'node:process'
import {npmDocument} from './registry-wait.mjs'

const version = process.argv[2]
assert.match(
  version ?? '',
  /^\d+\.\d+\.\d+(-nightly\.\d{14})?$/,
  'Name the exact SDK version, such as 0.1.0',
)
const published = await npmDocument(
  `${encodeURIComponent('@polymorfa/sdk')}/${version}`,
)
assert.ok(published, `@polymorfa/sdk@${version} is not on npm`)
execFileSync(
  'npm',
  ['install', '--ignore-scripts', '--save-exact', `@polymorfa/sdk@${version}`],
  {stdio: 'inherit'},
)
const path = 'contracts/connections.json'
const pin = JSON.parse(readFileSync(path, 'utf8'))
pin.releaseStatus = 'published'
pin.sdk.publishedVersion = version
writeFileSync(path, `${JSON.stringify(pin, null, 2)}\n`)
log(`Pinned @polymorfa/sdk@${version}. Run npm run verify, then commit.`)
