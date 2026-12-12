import type { Region } from '@core/agents/regions'
import type { StoryHistory } from '../platform/tauri'
import { prFiles } from './files'
import { prs } from './prs'

// What the Agent tab's stories point at: lines of the rate-limit PR's server/export.ts.

const { baseOid, headOid } = prs.rateLimit

/** The checkout's history for the PR, whose diff is the same one the Files tab lists. */
export const questionsHistory: StoryHistory = {
  parents: { [baseOid]: [], [headOid]: [baseOid] },
  diffs: { [`${baseOid}..${headOid}`]: prFiles.remote.status === 'ready' ? prFiles.remote.value : [] },
}

/** Lines the PR added, which the agent points at as the rate limit check. */
export const changedRegion: Region = {
  path: 'server/export.ts',
  at: 'head',
  commit: headOid,
  start: 9,
  end: 12,
  firstLine: '  const wait = limit.take(token)',
  role: 'the rate limit check',
  changed: true,
}

/** Lines the PR left alone, as the file was before it. */
export const unchangedRegion: Region = {
  path: 'server/export.ts',
  at: 'base',
  commit: baseOid,
  start: 4,
  end: 5,
  firstLine: 'export async function exportOrders(req: Request) {',
  role: 'where the token is read',
  changed: false,
}
