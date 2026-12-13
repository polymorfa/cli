// Compile an installed or built CLI package into one program with Bun.
//   node scripts/build-standalone.mjs [--package DIR] [--out DIR]
// The program is for the computer that builds it.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import console from 'node:console'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join, resolve} from 'node:path'
import process from 'node:process'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'

const BUN_VERSION = '1.4.4'
const {values} = parseArgs({
  options: {
    package: {type: 'string', default: '.'},
    out: {type: 'string', default: '.standalone/bin'},
  },
})
assert.ok(['darwin', 'linux'].includes(process.platform))
assert.equal(
  execFileSync('bun', ['--version'], {encoding: 'utf8'}).trim(),
  BUN_VERSION,
  `Install Bun ${BUN_VERSION}`,
)
const root = resolve(values.package)
const out = resolve(values.out)
const require = createRequire(join(root, 'package.json'))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
assert.equal(pkg.name, '@polymorfa/cli')

const {Config} = await import(
  pathToFileURL(require.resolve('@oclif/core')).href
)
const config = await Config.load({root, devPlugins: false, userPlugins: false})
const {manifest} = config.plugins.get(pkg.name)
const ids = Object.keys(manifest.commands).sort()
assert.ok(ids.length > 400, `Only ${ids.length} commands were found`)

// The keyring package picks its native file at run time. A compiled program
// needs that choice made now, so the file is embedded.
const keyring = createRequire(require.resolve('@napi-rs/keyring')).resolve(
  `@napi-rs/keyring-${process.platform}-${process.arch}${process.platform === 'linux' ? '-gnu' : ''}`,
)
// This build of jq carries its WebAssembly inside the JavaScript file.
const jq = require.resolve('jq-wasm/inline')

const work = join(root, '.standalone')
mkdirSync(work, {recursive: true})
mkdirSync(out, {recursive: true})
const embedded = {
  name: pkg.name,
  version: pkg.version,
  type: pkg.type,
  oclif: pkg.oclif,
}
writeFileSync(
  join(work, 'main.js'),
  `import {Plugin, execute} from '@oclif/core'
import {dirname} from 'node:path'
const manifest = ${JSON.stringify(manifest)}
const pjson = ${JSON.stringify(embedded)}
const commands = {
${ids.map((id) => `  ${JSON.stringify(id)}: () => import(${JSON.stringify(`../dist/commands/${id.replaceAll(':', '/')}.js`)}),`).join('\n')}
}
// Commands come from this program instead of a folder on disk.
class EmbeddedPlugin extends Plugin {
  async _manifest() {
    this.commandIDs = Object.keys(manifest.commands)
    return manifest
  }
  async findCommand(id, options = {}) {
    if (!Object.hasOwn(commands, id)) {
      if (options.must) throw new Error('command ' + id + ' not found')
      return undefined
    }
    const command = (await commands[id]()).default
    command.id = id
    command.plugin = this
    return command
  }
}
const root = dirname(process.execPath)
const plugin = new EmbeddedPlugin({isRoot: true, pjson, root})
await plugin.load()
await execute({
  loadOptions: {
    root,
    pjson,
    plugins: new Map([[plugin.name, plugin]]),
    devPlugins: false,
    userPlugins: false,
  },
})
`,
)
writeFileSync(
  join(work, 'build.js'),
  `const result = await Bun.build({
  entrypoints: [${JSON.stringify(join(work, 'main.js'))}],
  minify: {syntax: true, whitespace: true},
  compile: {
    // Baseline builds also run on older x64 processors.
    target: ${JSON.stringify(`bun-${process.platform}-${process.arch}${process.arch === 'x64' ? '-baseline' : ''}`)},
    outfile: ${JSON.stringify(join(out, 'polymorfa'))},
    // Bun reads .env and bunfig.toml from the current folder by default. A
    // downloaded project could then redirect a credential to another host.
    autoloadDotenv: false,
    autoloadBunfig: false,
  },
  plugins: [{
    name: 'embedded-files',
    setup(build) {
      build.onResolve({filter: /^jq-wasm$/}, () => ({path: ${JSON.stringify(jq)}}))
      build.onResolve({filter: /^@napi-rs\\/keyring$/}, () => ({path: 'keyring', namespace: 'native'}))
      build.onLoad({filter: /.*/, namespace: 'native'}, () => ({
        loader: 'js',
        resolveDir: ${JSON.stringify(root)},
        contents: ${JSON.stringify(`const native = require(${JSON.stringify(keyring)})\nexport const AsyncEntry = native.AsyncEntry`)},
      }))
    },
  }],
})
if (!result.success) throw new AggregateError(result.logs, 'Build failed')
`,
)
execFileSync('bun', [join(work, 'build.js')], {cwd: work, stdio: 'inherit'})

const name = `polymorfa-${process.platform}-${process.arch}`
execFileSync('tar', [
  '-czf',
  join(out, `${name}.tar.gz`),
  '-C',
  out,
  'polymorfa',
])
writeFileSync(
  join(out, `${name}.tar.xz`),
  execFileSync('xz', ['-9', '-T1', '-c'], {
    input: execFileSync('tar', ['-cf', '-', '-C', out, 'polymorfa'], {
      maxBuffer: 1 << 30,
    }),
    maxBuffer: 1 << 30,
  }),
)
console.log(`Built ${name} ${pkg.version} with ${ids.length} commands`)
