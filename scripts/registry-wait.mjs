import {URL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'

// npm accepts an upload before every read path serves it, sometimes minutes
// before. A short wait would report a published version as failed.
export async function waitFor(
  check,
  {
    timeoutMs = 10 * 60_000,
    intervalMs = 10_000,
    now = Date.now,
    sleep = (ms) => delay(ms),
  } = {},
) {
  const deadline = now() + timeoutMs
  while (true) {
    const result = await check()
    if (result !== undefined) return result
    if (now() + intervalMs > deadline) return undefined
    await sleep(intervalMs)
  }
}

const registry = 'https://registry.npmjs.org/'

/**
 * Reads one npm document: undefined when npm says it does not exist. A
 * registry error is not proof of absence, so it is retried and then thrown.
 */
export async function npmDocument(path, options = {}) {
  const request = options.fetch ?? globalThis.fetch
  const answer = await waitFor(
    async () => {
      const response = await request(new URL(path, registry), {
        signal: globalThis.AbortSignal.timeout(30_000),
        redirect: 'error',
      })
      if (response.status === 404) return {value: undefined}
      if (response.status === 429 || response.status >= 500) return undefined
      if (response.status !== 200)
        throw new Error(`npm lookup for ${path} returned ${response.status}`)
      return {value: await response.json()}
    },
    {timeoutMs: 60_000, intervalMs: 5_000, ...options},
  )
  if (!answer) throw new Error(`npm could not answer for ${path}`)
  return answer.value
}

/** Trusted publishing cannot create a package, so check before an upload. */
export async function npmPackageExists(name, options = {}) {
  return (await npmDocument(encodeURIComponent(name), options)) !== undefined
}
