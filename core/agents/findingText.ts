import { fenced } from '../domain/threadForAgent'
import { pathWithLines } from '../domain/codeLocation'
import { shortSha } from '../domain/words'
import type { Finding } from './findings'
import { asSentence } from './itemText'
import type { Region } from './regions'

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
  const found = finding.found.own ? 'in your checkout' : `at ${shortSha(finding.found.head)}`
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

/** The title as a sentence, then Now: Comment on the PR's text. */
export function commentText({ title, now }: Finding): string {
  return `${asSentence(title)} ${now}`
}

/** "export.ts:20": the first region's file and first line. */
export function findingPlace(finding: Finding): string {
  const first = finding.regions[0]
  if (!first) return ''

  return pathWithLines(fileName(first.path), { start: first.start, end: first.start })
}
