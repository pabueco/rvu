#!/usr/bin/env node
// Pushes to a sandbox branch: `node scripts/sandbox-push.mjs seed/plain` adds a
// commit that changes the diff. `--restack` force-pushes the same changes under
// a new commit, the way a restack does.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = 'pabueco/codecomms-sandbox'
const [branch, flag] = process.argv.slice(2)
if (!branch?.startsWith('seed/')) throw new Error('Only seed/ branches of the sandbox can be pushed to.')

const dir = mkdtempSync(join(tmpdir(), 'codecomms-push-'))
const git = (...args) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim()
try {
  execFileSync('gh', ['repo', 'clone', REPO, dir, '--', '--branch', branch], { stdio: 'pipe' })
  if (flag === '--restack') {
    git('commit', '--amend', '-m', `Restacked ${Date.now()}`, '--allow-empty')
    git('push', '-f', 'origin', branch)
  } else {
    appendFileSync(join(dir, 'changes.txt'), `change ${Date.now()}\n`)
    git('add', '.')
    git('commit', '-m', `Change ${Date.now()}`)
    git('push', 'origin', branch)
  }
  console.log(git('rev-parse', 'HEAD'))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
