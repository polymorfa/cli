import assert from 'node:assert/strict'
import {test} from 'node:test'
import {npmDocument, npmPackageExists, waitFor} from './registry-wait.mjs'

function clock() {
  let time = 0
  return {
    now: () => time,
    sleep: async (ms) => {
      time += ms
    },
  }
}
const reply = (status, body) => ({status, json: async () => body})

test('a version that appears after two minutes still counts as published', async () => {
  const time = clock()
  assert.equal(
    await waitFor(
      async () => (time.now() < 130_000 ? undefined : '0.1.0'),
      time,
    ),
    '0.1.0',
  )
})

test('waiting ends after ten minutes without claiming publication', async () => {
  const time = clock()
  assert.equal(await waitFor(async () => undefined, time), undefined)
  assert.equal(time.now(), 10 * 60_000)
})

test('a registry outage never reads as a missing package', async () => {
  for (const [status, message] of [
    [503, /could not answer/],
    [429, /could not answer/],
    [403, /returned 403/],
  ])
    await assert.rejects(
      npmPackageExists('@polymorfa/cli', {
        fetch: async () => reply(status),
        ...clock(),
      }),
      message,
    )
})

test('a package is missing only when npm answers 404', async () => {
  const seen = []
  const request = (status) => async (url) => {
    seen.push(url.href)
    return reply(status, {'dist-tags': {}})
  }
  const options = {...clock()}
  assert.equal(
    await npmPackageExists('@polymorfa/cli', {fetch: request(404), ...options}),
    false,
  )
  assert.equal(
    await npmPackageExists('@polymorfa/cli', {fetch: request(200), ...options}),
    true,
  )
  assert.equal(
    await npmDocument('x/latest', {fetch: request(404), ...options}),
    undefined,
  )
  assert.equal(seen[0], 'https://registry.npmjs.org/%40polymorfa%2Fcli')
})
