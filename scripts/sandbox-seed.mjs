#!/usr/bin/env node
// Creates the private test repo and seeds it with PRs, a stack with a side
// branch, and threads. Safe to rerun: it skips what already exists.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const REPO = 'pabueco/codecomms-sandbox'

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim()
const tryGh = (...args) => {
  try {
    return gh(...args)
  } catch {
    return null
  }
}

if (tryGh('repo', 'view', REPO, '--json', 'name') === null) {
  gh('repo', 'create', REPO, '--private', '--description', 'Test data for CodeComms. Safe to delete.')
  console.log(`Created ${REPO}`)
}

const dir = mkdtempSync(join(tmpdir(), 'codecomms-sandbox-'))
const git = (...args) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim()

try {
  gh('repo', 'clone', REPO, dir)
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n') + '\n'

  if (!git('ls-remote', '--heads', 'origin', 'main')) {
    git('checkout', '-B', 'main')
    writeFileSync(join(dir, 'app.txt'), lines)
    writeFileSync(join(dir, 'README.md'), '# CodeComms sandbox\n\nTest data for CodeComms. Safe to delete.\n')
    git('add', '.')
    git('commit', '-m', 'Initial commit')
    git('push', '-u', 'origin', 'main')
  }
  git('fetch', 'origin')

  // One account can't be "someone else", but a bot on a code thread counts as
  // another person. This posts as github-actions[bot] on request.
  git('checkout', '-B', 'main', 'origin/main')
  const workflow = join(dir, '.github/workflows/bot-reply.yml')
  if (!existsSync(workflow)) {
    mkdirSync(dirname(workflow), { recursive: true })
    writeFileSync(
      workflow,
      `name: bot-reply
on:
  workflow_dispatch:
    inputs:
      comment_id: { required: true }
      pr: { required: true }
      body: { required: true }
permissions:
  pull-requests: write
jobs:
  reply:
    runs-on: ubuntu-latest
    steps:
      - env:
          GH_TOKEN: \${{ github.token }}
          BODY: \${{ inputs.body }}
        run: gh api "repos/\${{ github.repository }}/pulls/\${{ inputs.pr }}/comments/\${{ inputs.comment_id }}/replies" -f body="$BODY"
`,
    )
    git('add', '.')
    git('commit', '-m', 'Add bot-reply workflow')
    git('push', 'origin', 'main')
    git('fetch', 'origin')
  }

  const open = JSON.parse(
    gh('pr', 'list', '--repo', REPO, '--state', 'open', '--limit', '100', '--json', 'headRefName,number'),
  )
  const ensurePr = (branch, base, title, file, line) => {
    const existing = open.find(p => p.headRefName === branch)
    if (existing) return existing.number
    git('checkout', '-B', branch, `origin/${base}`)
    const content = lines.replace(`line ${line}\n`, `line ${line} changed on ${branch}\n`)
    writeFileSync(join(dir, file), content)
    git('add', '.')
    git('commit', '-m', title)
    git('push', '-f', '-u', 'origin', branch)
    git('fetch', 'origin')
    const url = gh(
      'pr',
      'create',
      '--repo',
      REPO,
      '--head',
      branch,
      '--base',
      base,
      '--title',
      title,
      '--body',
      `Seeded PR: ${title}`,
    )
    return Number(url.split('/').pop())
  }

  const plain = ensurePr('seed/plain', 'main', 'Plain PR on trunk', 'plain.txt', 5)
  const a = ensurePr('seed/stack-a', 'main', 'Stack: first', 'stack-a.txt', 5)
  const b = ensurePr('seed/stack-b', 'seed/stack-a', 'Stack: second', 'stack-b.txt', 5)
  const c = ensurePr('seed/stack-c', 'seed/stack-b', 'Stack: third', 'stack-c.txt', 5)
  const side = ensurePr('seed/stack-side', 'seed/stack-a', 'Stack: side branch', 'stack-side.txt', 5)

  const threadCount = Number(gh('api', `repos/${REPO}/pulls/${plain}/comments`, '--jq', 'length'))
  if (threadCount === 0) {
    const sha = gh('api', `repos/${REPO}/pulls/${plain}`, '--jq', '.head.sha')
    gh(
      'api',
      `repos/${REPO}/pulls/${plain}/comments`,
      '-f',
      'body=Seeded thread on the changed line',
      '-f',
      `commit_id=${sha}`,
      '-f',
      'path=plain.txt',
      '-F',
      'line=5',
      '-f',
      'side=RIGHT',
    )
    gh('pr', 'comment', String(plain), '--repo', REPO, '--body', 'Seeded main-thread comment')
  }

  console.log(JSON.stringify({ plain, a, b, c, side }))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
