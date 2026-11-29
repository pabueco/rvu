import type { SyncProgress, SyncStage } from '../sync/engine'

export type StageRowStage = Exclude<SyncStage, 'done'>

export interface StageRow {
  stage: StageRowStage
  status: 'done' | 'now' | 'later'
  count: string | null
}

const STAGE_ORDER: SyncStage[] = ['listing', 'threads', 'checks', 'done']
const ROW_STAGES: StageRowStage[] = ['listing', 'threads', 'checks']

/** Where each stage starts and ends on the bar, in percent. Threads take longest. */
const SHARES: Record<StageRowStage, { from: number; to: number }> = {
  listing: { from: 0, to: 10 },
  threads: { from: 10, to: 80 },
  checks: { from: 80, to: 100 },
}

/** A repo without progress yet hasn't started listing. */
const NOT_STARTED: Omit<SyncProgress, 'repo'> = { stage: 'listing', done: 0, total: null }

function repoPercent(progress: SyncProgress | null): number {
  const { stage, done, total } = progress ?? NOT_STARTED
  if (stage === 'done') return 100

  const { from, to } = SHARES[stage]
  // Listing has no total, so it can't say how far along it is.
  if (total === null) return from
  if (total === 0) return to
  // Multiplying first keeps whole results exact.
  return from + ((to - from) * done) / total
}

/** 0 to 100, for every repo's initial sync together. A repo without progress yet counts as 0. */
export function syncPercent(progress: (SyncProgress | null)[]): number {
  if (!progress.length) return 0
  const sum = progress.reduce((total, p) => total + repoPercent(p), 0)
  return Math.floor(sum / progress.length)
}

function countText(stage: StageRowStage, inStage: Omit<SyncProgress, 'repo'>[]): string {
  const done = inStage.reduce((sum, p) => sum + p.done, 0)
  if (stage === 'listing') return `${done} open`
  const total = inStage.reduce((sum, p) => sum + (p.total ?? 0), 0)
  return `${done} of ${total}`
}

/** The three stages for the bar's list. Counts only for the stage being worked on. */
export function stageRows(progress: (SyncProgress | null)[]): StageRow[] {
  const all = progress.map(p => p ?? NOT_STARTED)

  return ROW_STAGES.map(stage => {
    const inStage = all.filter(p => p.stage === stage)
    if (inStage.length) return { stage, status: 'now', count: countText(stage, inStage) }

    const position = STAGE_ORDER.indexOf(stage)
    const allPast = all.every(p => STAGE_ORDER.indexOf(p.stage) > position)
    return { stage, status: allPast ? 'done' : 'later', count: null }
  })
}
