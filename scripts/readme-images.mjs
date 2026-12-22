#!/usr/bin/env node
// Regenerates the README's screenshots from Storybook stories: `pnpm readme:images`.
// Builds Storybook, serves the build on a free port, shoots each story with headless
// Chromium, and replaces docs/images/ only when every shot worked.
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'

const SHOTS = [
  { story: 'appshell--busy-inbox', file: 'inbox.png' },
  { story: 'appshell--busy-overview', file: 'overview.png' },
  { story: 'appshell--stack-files', file: 'files.png' },
  { story: 'appshell--agent-report', file: 'agent.png' },
  { story: 'appshell--document-open', file: 'documents.png' },
]

// The size the full-window stories frame the app at.
const WIDTH = 1680
const HEIGHT = 1050

const shoot = promisify(execFile)

const root = join(import.meta.dirname, '..')
const output = join(root, 'docs/images')
const work = mkdtempSync(join(tmpdir(), 'rvu-readme-images-'))
const build = join(work, 'storybook')

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

function serve(dir) {
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname))
    const file = join(dir, path.endsWith('/') ? `${path}index.html` : path)
    if (!file.startsWith(dir) || !existsSync(file)) {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
    response.end(readFileSync(file))
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)))
}

function chromium() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  const versions = (existsSync(cache) ? readdirSync(cache) : [])
    .filter(name => name.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]))
  for (const version of versions.reverse()) {
    for (const platform of readdirSync(join(cache, version))) {
      const binary = join(cache, version, platform, 'chrome-headless-shell')
      if (existsSync(binary)) return binary
    }
  }
  throw new Error(
    `No chrome-headless-shell in ${cache}. Install it with: npx playwright install chromium-headless-shell`,
  )
}

// A wrong id would still give a picture, of Storybook's error page, so check them first.
function checkStories() {
  const { entries } = JSON.parse(readFileSync(join(build, 'index.json'), 'utf8'))
  const missing = SHOTS.filter(shot => !entries[shot.story])
  if (missing.length) throw new Error(`No such stories: ${missing.map(shot => shot.story).join(', ')}`)
}

// Ctrl-C skips `finally`, and the build is large.
process.once('SIGINT', () => {
  rmSync(work, { recursive: true, force: true })
  process.exit(130)
})

let server
try {
  // Before the build, so a missing browser fails fast.
  const browser = chromium()

  console.log('Building Storybook…')
  execFileSync('pnpm', ['exec', 'storybook', 'build', '--quiet', '-o', build], { cwd: root, stdio: 'pipe' })
  checkStories()

  server = await serve(build)
  const { port } = server.address()

  for (const { story, file } of SHOTS) {
    console.log(`Shooting ${story}`)
    const url = `http://127.0.0.1:${port}/iframe.html?id=${story}&viewMode=story&globals=theme:dark`
    // Async, so this process's server can answer the browser meanwhile.
    await shoot(
      browser,
      [
        '--headless',
        `--window-size=${WIDTH},${HEIGHT}`,
        '--force-device-scale-factor=2',
        '--hide-scrollbars',
        '--virtual-time-budget=20000',
        `--screenshot=${join(work, file)}`,
        url,
      ],
      { timeout: 120_000 },
    )
  }

  mkdirSync(output, { recursive: true })
  for (const { file } of SHOTS) copyFileSync(join(work, file), join(output, file))
  console.log(`Wrote ${SHOTS.length} images to docs/images/`)
} catch (error) {
  // A failed build says why in its output, not in the error.
  if (error.stdout) console.error(String(error.stdout).slice(-3000))
  console.error(error.message)
  process.exitCode = 1
} finally {
  server?.close()
  rmSync(work, { recursive: true, force: true })
}
