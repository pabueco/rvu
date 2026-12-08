// Where a stack's PRs and their code threads show in its combined diff.
import { parseDiffHunk } from '../domain/diffHunk'
import { interdiff, mapLine, ownChanges } from '../domain/ownChanges'
import type { FileChange } from '../domain/prFiles'
import type { CommentPlace, PullRequest } from '../domain/types'
import { mainLine, stackPosition, type StackView } from './stacks'

/** A PR with its place in the stack, for a StackPlace badge. */
export interface PlacedPr {
  place: number
  pr: PullRequest
}

type Members = Pick<StackView, 'members'>

/** The PRs in the stack's order, bottom first, each with its place. */
function placed(stack: Members, members: StackView['members']): PlacedPr[] {
  return members
    .map(member => ({ place: stackPosition(stack, member.pr.key)!.place, pr: member.pr }))
    .sort((a, b) => a.place - b.place)
}

/** The main-line PRs that changed each path, bottom first. From each PR's own files, by PR key. */
export function filePlaces(stack: Members, ownFiles: ReadonlyMap<string, FileChange[]>): Map<string, PlacedPr[]> {
  const places = new Map<string, PlacedPr[]>()

  for (const placedPr of placed(stack, mainLine(stack))) {
    for (const file of ownFiles.get(placedPr.pr.key) ?? []) {
      const prs = places.get(file.path) ?? []
      prs.push(placedPr)
      places.set(file.path, prs)
    }
  }

  return places
}

/** The PRs on side branches, bottom first, for the line under the tree. */
export function sideBranchPrs(stack: Members): PlacedPr[] {
  return placed(
    stack,
    stack.members.filter(m => m.branchDepth > 0),
  )
}

export const FILE_BADGES = 3

/** At most FILE_BADGES badges, then how many more. */
export function badgeRow(places: PlacedPr[]): { shown: PlacedPr[]; more: number } {
  return { shown: places.slice(0, FILE_BADGES), more: Math.max(0, places.length - FILE_BADGES) }
}

/**
 * Where a thread placed on its PR's head sits in the combined diff. New-side lines are mapped from
 * the PR's own change (`own`) to the stack's (`combined`). Null puts it above the first hunk.
 */
export function placeInCombined(
  place: CommentPlace | null,
  own: FileChange | undefined,
  combined: FileChange | undefined,
): CommentPlace | null {
  if (!place) return null
  // Old-side and file threads keep their place: the diff puts them above anyway.
  if (place.subject === 'file' || place.side === 'old') return place
  if (!own?.patch || !combined?.patch) return null

  const diff = interdiff(ownChanges(own.patch), ownChanges(combined.patch))
  if (!diff) return null

  // A line the PR added that a later PR removed or rewrote: mapLine alone would put it on its replacement.
  if (diff.onlyOlder.some(change => change.kind === 'add' && change.at === place.end)) return null

  const end = mapLine(place.end, diff, 'end')
  const start = place.startSide === 'new' ? mapLine(place.start, diff) : place.start
  const isInPatch = parseDiffHunk(combined.patch).some(line => line.newLine === end)
  if (!isInPatch) return null

  return { ...place, start, end: Math.max(start, end) }
}
