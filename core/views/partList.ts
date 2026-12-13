// What Agent › Breakdown says: the groups of a map's parts, a row's second line, and the closing lines.
import { sectionOf, type Finding } from '../agents/findings'
import type { ChangedRange } from '../agents/partChecks'
import { FIT_LABELS, type Part, type PartKind } from '../agents/parts'
import type { Region } from '../agents/regions'
import type { Mapped, Review } from '../agents/review'
import { pathWithLines } from '../domain/codeLocation'
import { plural, shortSha } from '../domain/words'

export type PartGroup = 'claims' | 'unmentioned' | 'mechanical' | 'tests'

export const PART_GROUP_LABELS: Record<PartGroup, string> = {
  claims: 'From the description',
  unmentioned: 'Not in the description',
  mechanical: 'Mechanical',
  tests: 'Tests',
}

const GROUP_OF_KIND: Record<PartKind, PartGroup> = {
  claim: 'claims',
  unmentioned: 'unmentioned',
  mechanical: 'mechanical',
  tests: 'tests',
}

const GROUP_ORDER: readonly PartGroup[] = ['claims', 'unmentioned', 'mechanical', 'tests']

const MAX_UNCOVERED_LISTED = 10

/** Mechanical edits and tests rarely need reading, so they start folded. */
export const partGroupFoldedByDefault = (group: PartGroup): boolean => group === 'mechanical' || group === 'tests'

export const groupOf = (part: Part): PartGroup => GROUP_OF_KIND[part.kind]

/** Where a part's code is now: its changes (at base for a deletion), and where its moves arrived. */
const placedRegions = (part: Part): Region[] => [...part.changes, ...part.moves.map(move => move.to)]

/** Every region a part names: its changes, and both sides of its moves. */
const allRegions = (part: Part): Region[] => [...part.changes, ...part.moves.flatMap(move => [move.from, move.to])]

const filesOf = (part: Part): string[] => placedRegions(part).map(region => region.path)

const distinct = (values: readonly string[]): string[] => [...new Set(values)]

/** The groups that have parts, in order. Claims by order, the rest as reported. `count` is what the header shows. */
export function partGroups(
  parts: readonly Part[],
  generated: readonly string[],
): { group: PartGroup; parts: Part[]; count: number | string }[] {
  return GROUP_ORDER.flatMap(group => {
    const members = parts.filter(part => groupOf(part) === group)
    const extraFiles = group === 'mechanical' ? generated : []
    if (members.length === 0 && extraFiles.length === 0) return []

    return [{ group, parts: sortedClaims(group, members), count: countOf(group, members, extraFiles) }]
  })
}

function sortedClaims(group: PartGroup, members: Part[]): Part[] {
  if (group !== 'claims') return members

  return [...members].sort((a, b) => claimOrder(a) - claimOrder(b))
}

const claimOrder = (part: Part): number => (part.kind === 'claim' ? part.order : 0)

/** Mechanical and Tests count files, since their parts are rarely worth counting. */
function countOf(group: PartGroup, members: Part[], extraFiles: readonly string[]): number | string {
  if (group === 'claims' || group === 'unmentioned') return members.length

  return plural(distinct([...members.flatMap(filesOf), ...extraFiles]).length, 'file')
}

/** Breakdown's count in the segmented control. */
export function breakdownCount(parts: readonly Part[]): number {
  return parts.filter(part => part.kind === 'claim' || part.kind === 'unmentioned').length
}

/** The parts j and k step through: the groups' order, leaving out folded groups. */
export function partOrder(parts: readonly Part[], folded: (group: PartGroup) => boolean): Part[] {
  return partGroups(parts, [])
    .filter(({ group }) => !folded(group))
    .flatMap(({ parts: members }) => members)
}

/** The line under a part's title. */
export function partDetail(part: Part, parts: readonly Part[], findings: number): string {
  const found = findings > 0 ? plural(findings, 'finding') : null

  return [...detailParts(part, parts), found].filter(text => text !== null && text !== '').join(' · ')
}

function detailParts(part: Part, parts: readonly Part[]): string[] {
  switch (part.kind) {
    case 'claim':
      return part.fit.kind === 'matches' ? [FIT_LABELS.matches] : [FIT_LABELS[part.fit.kind], part.fit.note]
    case 'unmentioned':
      return [firstLine(part)]
    case 'mechanical':
      return part.mechanical.kind === 'rename'
        ? [`${part.mechanical.from} → ${part.mechanical.to}`, fileCount(part)]
        : [fileCount(part)]
    case 'tests':
      return [testsDetail(part, parts)]
  }
}

const fileCount = (part: Part): string => plural(distinct(filesOf(part)).length, 'file')

function firstLine(part: Part): string {
  const first = placedRegions(part)[0]
  if (!first) return ''

  return rangeText({ path: first.path, at: first.at, start: first.start, end: first.start })
}

function testsDetail(part: Extract<Part, { kind: 'tests' }>, parts: readonly Part[]): string {
  const covered = part.covers.flatMap(id => parts.find(candidate => candidate.id === id)?.title ?? [])
  if (covered.length === 0) return fileCount(part)

  return `Tests ${covered.join(', ')}`
}

/** The findings found at `head` on the part's lines or either side of its moves, dismissed ones left out. */
export function linkedFindings(part: Part, findings: readonly Finding[], head: string): Finding[] {
  const regions = allRegions(part)

  return findings.filter(
    finding =>
      finding.found.head === head &&
      sectionOf(finding) !== 'dismissed' &&
      finding.regions.some(found => regions.some(region => overlap(found, region))),
  )
}

type Lines = Pick<Region, 'path' | 'at' | 'start' | 'end'>

const overlap = (a: Lines, b: Lines): boolean =>
  a.path === b.path && a.at === b.at && a.start <= b.end && b.start <= a.end

/** "Mapped at 4f2a1c9": the head the review read, in a part's ⋯. */
export const mappedLine = ({ own, head }: Pick<Review, 'own' | 'head'>): string =>
  // A snapshot of the viewer's checkout was never pushed, so its SHA would name nothing they know.
  own ? 'Mapped in your checkout' : `Mapped at ${shortSha(head)}`

export function uncoveredLine(mapped: Mapped | null): string | null {
  if (!mapped || mapped.uncovered.length === 0) return null

  const listed = mapped.uncovered.slice(0, MAX_UNCOVERED_LISTED).map(rangeText)
  const rest = mapped.uncovered.length - listed.length
  if (rest > 0) listed.push(`and ${rest} more`)

  return `Changed lines in no part: ${listed.join(', ')}`
}

function rangeText({ path, at, start, end }: ChangedRange): string {
  const place = pathWithLines(path, { start, end })

  return at === 'base' ? `${place} (removed)` : place
}

export function generatedLine(generated: readonly string[]): string | null {
  if (generated.length === 0) return null

  return `${plural(generated.length, 'generated file')}, not mapped: ${generated.join(', ')}`
}
