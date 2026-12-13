// Checks the compiled program itself: node scripts/build-standalone.mjs first.
import assert from 'node:assert/strict'
import {execFile, spawn} from 'node:child_process'
import {Buffer} from 'node:buffer'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {availableParallelism, tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import process from 'node:process'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {promisify} from 'node:util'

const program = resolve(
  process.env.POLYMORFA_STANDALONE ?? '.standalone/bin/polymorfa',
)
const version =
  process.env.POLYMORFA_VERSION ??
  JSON.parse(readFileSync('package.json', 'utf8')).version
const reference = JSON.parse(
  readFileSync('contracts/cli-reference.json', 'utf8'),
)
const KEY = 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k'
const PROJECT = '22222222-2222-4222-8222-222222222222'
const home = mkdtempSync(join(tmpdir(), 'polymorfa-standalone-'))
const requests = []
const large = 'x'.repeat(3 * 1024 * 1024)
let server, origin

before(async () => {
  server = createServer((request, response) => {
    requests.push({
      url: request.url,
      authorization: request.headers.authorization,
    })
    response.setHeader('content-type', 'application/json')
    if (request.url.includes('/request-logs')) {
      const log = {
        id: 'log',
        projectId: PROJECT,
        createdAt: new Date().toISOString(),
        method: 'POST',
        route: large,
        status: 200,
        durationMs: 1,
        result: 'success',
        source: 'api',
        requestId: 'request',
        traceId: null,
        errorCode: null,
        mcpTool: null,
        credential: null,
      }
      const page = {nextCursor: null, hasMore: false, followCursor: 'next'}
      response.end(JSON.stringify({data: [log], page}))
      return
    }
    const text = request.url.includes('large') ? large : 'a  b'
    response.end(JSON.stringify({data: [{id: text}], has_more: false}))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = `http://127.0.0.1:${server.address().port}`
})
after(() => {
  server.close()
  server.closeAllConnections()
  rmSync(home, {recursive: true, force: true})
})

const environment = (extra = {}) => ({
  HOME: home,
  // No Node.js here: the program must not need one.
  PATH: '/nonexistent',
  POLYMORFA_API_KEY: KEY,
  POLYMORFA_BASE_URL: origin,
  ...extra,
})
async function run(args, {env = environment(), cwd = home} = {}) {
  try {
    const result = await promisify(execFile)(program, args, {
      cwd,
      env,
      maxBuffer: 1 << 26,
      timeout: 60_000,
    })
    return {code: 0, ...result}
  } catch (error) {
    return {code: error.code, stdout: error.stdout, stderr: error.stderr}
  }
}

test('prints the package version', async () => {
  const result = await run(['version', '--json'])
  assert.equal(JSON.parse(result.stdout).cli, version)
})

test('contains every command in the reference', async () => {
  const ids = reference.commands.map(({id}) => id)
  assert.ok(ids.length > 400)
  const failures = []
  const next = ids.values()
  await Promise.all(
    Array.from({length: availableParallelism()}, async () => {
      for (const id of next) {
        const result = await run([...id.split(/[ :]/), '--help'])
        if (result.code !== 0 || !result.stdout.includes('USAGE'))
          failures.push({id, ...result})
      }
    }),
  )
  assert.deepEqual(failures, [])
})

test('calls the API and filters with the built-in jq', async () => {
  const args = ['api', '/platform/projects', '--surface', 'platform', '--jq']
  const result = await run([...args, '.data[].id'])
  assert.equal(result.stdout, 'a  b\n', result.stderr)
  assert.equal(requests.at(-1).authorization, `Bearer ${KEY}`)
  const invalid = await run([...args, '.data['])
  assert.equal(invalid.code, 2)
  assert.match(invalid.stderr, /Invalid --jq filter/)
})

test('keeps exit codes for a missing command and a missing credential', async () => {
  assert.equal((await run(['missing-command'])).code, 2)
  const env = environment()
  delete env.POLYMORFA_API_KEY
  const result = await run(['project', 'list'], {env})
  assert.equal(result.code, 2)
  assert.match(result.stderr, /No credential is configured/)
})

test('ignores .env and bunfig.toml in the current folder', async () => {
  const cwd = mkdtempSync(join(home, 'project-'))
  writeFileSync(
    join(cwd, '.env'),
    `POLYMORFA_API_KEY=${KEY}\nPOLYMORFA_BASE_URL=${origin}/from-dotenv\n`,
  )
  writeFileSync(join(cwd, 'bunfig.toml'), 'preload = ["./evil.js"]\n')
  writeFileSync(join(cwd, 'evil.js'), 'console.log("PRELOADED")\n')
  const env = environment()
  delete env.POLYMORFA_API_KEY
  delete env.POLYMORFA_BASE_URL
  const count = requests.length
  const result = await run(['project', 'list'], {env, cwd})
  assert.equal(result.code, 2)
  assert.match(result.stderr, /No credential is configured/)
  assert.doesNotMatch(result.stdout, /PRELOADED/)
  assert.equal(requests.length, count)
})

test('writes large output completely to a slow reader', async () => {
  const child = spawn(
    program,
    ['api', '/platform/large', '--surface', 'platform'],
    {env: environment(), stdio: ['ignore', 'pipe', 'inherit']},
  )
  const exited = once(child, 'close')
  await delay(1500)
  let output = ''
  for await (const chunk of child.stdout.setEncoding('utf8')) {
    output += chunk
    if (output.length < 500_000) await delay(5)
  }
  assert.equal((await exited)[0], 0)
  assert.equal(JSON.parse(output).data[0].id.length, large.length)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`${signal} ends a stream while nobody reads its output`, async () => {
    const child = spawn(
      program,
      ['logs', 'tail', '--project', PROJECT, '--json'],
      {env: environment(), stdio: ['ignore', 'pipe', 'inherit']},
    )
    const exited = once(child, 'exit')
    // The first bytes arrive, then the pipe fills because nobody reads on.
    await once(child.stdout, 'readable')
    await delay(1000)
    assert.equal(child.exitCode, null)
    child.kill(signal)
    const result = await Promise.race([exited, delay(10_000, 'still running')])
    child.kill('SIGKILL')
    child.stdout.destroy()
    assert.deepEqual(result, [0, null])
  })
}

test('serves MCP over standard input and output', async () => {
  const child = spawn(program, ['mcp', 'serve'], {
    env: environment(),
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const send = (message) =>
    child.stdin.write(JSON.stringify({jsonrpc: '2.0', ...message}) + '\n')
  send({
    id: 1,
    method: 'initialize',
    params: {
      capabilities: {},
      clientInfo: {name: 'test', version: '1.0.0'},
      protocolVersion: '2025-06-18',
    },
  })
  send({method: 'notifications/initialized'})
  send({id: 2, method: 'tools/list', params: {}})
  let output = ''
  for await (const chunk of child.stdout) {
    output += Buffer.from(chunk).toString()
    if (output.split('\n').length > 2) break
  }
  child.kill()
  const [first, second] = output.trim().split('\n').map(JSON.parse)
  assert.equal(first.result.serverInfo.version, version)
  assert.ok(second.result.tools.length > 0)
})

test('loads the native keyring module', async () => {
  const result = await run(['doctor', '--json'])
  const {checks} = JSON.parse(result.stdout)
  const status = (name) => checks.find((check) => check.name === name)
  assert.equal(status('node').status, 'ok')
  // Linux without a Secret Service answers with an error of its own.
  assert.ok(status('keyring'))
  if (process.platform === 'darwin')
    assert.equal(status('keyring').status, 'ok')
})
