import { writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'vitest'
import { emptyLocalState, deriveThreadViews } from '../../core/domain/threadView'
import type { PullSnapshot } from '../../core/domain/types'

// Writes what a copy of the app's database derives, for checking against GitHub
// by hand: CODECOMMS_AUDIT=/path/to/copy.db pnpm test:e2e audit
const dbPath = process.env.CODECOMMS_AUDIT

describe.runIf(dbPath)('audit', () => {
  it('dumps states', () => {
    const db = new DatabaseSync(dbPath!)
    const rows = db.prepare('SELECT doc FROM pr_snapshot').all() as { doc: string }[]
    const snapshots = rows.map(r => JSON.parse(r.doc) as PullSnapshot)
    const views = deriveThreadViews({
      snapshots,
      viewer: { login: 'pabueco', teams: ['acme/developers'] },
      local: emptyLocalState(),
    })

    const tally: Record<string, number> = {}
    for (const v of views) {
      const k = `${v.state}/${v.thread.kind}`
      tally[k] = (tally[k] ?? 0) + 1
    }
    const lines = [JSON.stringify(tally, null, 1)]
    for (const v of views.filter(
      x => (x.state === 'needs_you' || x.state === 'waiting') && x.pr.repo !== 'pabueco/codecomms-sandbox',
    )) {
      const last = v.lastMessage
      const review = last?.reviewState ?? ''
      lines.push(
        `${v.state.padEnd(9)} #${v.pr.number} ${v.thread.kind.padEnd(14)} author=${v.pr.author?.login} last=${last?.actor?.login ?? '-'} ${review} ${last?.at ?? ''} :: ${v.reason}`,
      )
    }
    writeFileSync(`${dbPath}.txt`, `${lines.join('\n')}\n`)
  })
})
