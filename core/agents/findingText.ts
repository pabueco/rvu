import type { CommentPlace } from '../domain/types'
import { parseDiffHunk, splitHunks } from '../domain/diffHunk'
import { fenced } from '../domain/threadForAgent'
import { pathWithLines } from '../domain/codeLocation'
import type { Finding } from './findings'
import type { Region } from './regions'

const SHORT_SHA_LENGTH = 7

export type RegionCode = { kind: 'diff' | 'code'; text: string }

const fileName = (path: string) => path.split('/').pop() ?? path

function regionForAgent(region: Region, code: RegionCode | null): string {
  const place = pathWithLines(region.path, { start: region.start, end: region.end })
  const changed = region.changed ? 'changed in this PR' : 'not changed'
  const header = `${place} at ${region.at} · ${changed} · ${region.role}`

  return code ? `${header}\n${fenced(code.text, code.kind === 'diff' ? 'diff' : '')}` : header
}

/**
 * A finding as text for a coding agent's prompt, as threadForAgent does a thread: the claim, then each
 * region with its code, which `codeOf` reads at the region's own commit.
 */
export function findingForAgent(
  finding: Finding,
  pr: { number: number },
  codeOf: (region: Region) => RegionCode | null,
): string {
  const found = finding.found.own ? 'in your checkout' : `at ${finding.found.head.slice(0, SHORT_SHA_LENGTH)}`
  const header = `${finding.kind}: ${finding.title} (PR #${pr.number}, found ${found})`

  const claim = [
    `Before: ${finding.before}`,
    `Now: ${finding.now}`,
    `How to check: ${finding.howToCheck}`,
    ...(finding.unconfirmed ? [`Couldn't confirm: ${finding.unconfirmed}`] : []),
  ]

  return [header, claim.join('\n'), ...finding.regions.map(region => regionForAgent(region, codeOf(region)))].join(
    '\n\n',
  )
}

/** Several, separated by a rule, as threadsForAgent does. */
export const findingsForAgent = (texts: readonly string[]): string => texts.join('\n\n---\n\n')

/** The title as a sentence, then Now: Comment on the PR's text. */
export function commentText({ title, now }: Finding): string {
  const sentence = /[.!?]$/.test(title) ? title : `${title}.`

  return `${sentence} ${now}`
}

/** The first region's lines, clipped to the diff hunk they touch, so GitHub takes the comment. */
export function commentPlace(region: Region, patch: string | null): CommentPlace {
  const side = region.at === 'head' ? 'new' : 'old'

  const numbersInRegion = splitHunks(parseDiffHunk(patch)).map(({ lines }) =>
    lines
      .map(line => (side === 'new' ? line.newLine : line.oldLine))
      .filter((number): number is number => number !== null && number >= region.start && number <= region.end),
  )
  const numbers = numbersInRegion.find(inHunk => inHunk.length > 0)
  if (!numbers) return { subject: 'file' }

  return { subject: 'lines', side, startSide: side, start: Math.min(...numbers), end: Math.max(...numbers) }
}

/** "export.ts:20": the first region's file and first line. */
export function findingPlace(finding: Finding): string {
  const first = finding.regions[0]
  if (!first) return ''

  return pathWithLines(fileName(first.path), { start: first.start, end: first.start })
}
