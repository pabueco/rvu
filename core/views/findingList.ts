// What Agent › Findings says: sections, a row's second line and mark, the footer's line, and the review line.
import {
  lastStatus,
  sectionOf,
  SECTIONS,
  sortFindings,
  type DismissReason,
  type Finding,
  type FindingSection,
  type Handoff,
  type StatusEntry,
  type StatusEvent,
} from '../agents/findings'
import { newestReview, type Review } from '../agents/review'
import { pathWithLines, placeOf, sideLines } from '../domain/codeLocation'
import { agoText } from '../domain/preview'
import { sameLogin } from '../domain/threadState'
import { shortSha } from '../domain/words'
import type { ThreadView } from '../domain/threadView'
import type { CommentPlace } from '../domain/types'

/** Where a comment or reply the finding handed off to stands: still a draft, on GitHub, or neither. */
export type HandoffState = 'draft' | 'sent' | 'none'

/** What a row's second line starts with: what was decided, or the viewer's unsent draft. */
export type FindingMark = 'draft' | 'agreed' | 'addressed' | 'dismissed'

export const SECTION_LABELS: Record<FindingSection, string> = {
  'to-check': 'To check',
  agreed: 'Agreed',
  addressed: 'Addressed',
  dismissed: 'Dismissed',
}

export const REASON_LABELS: Record<DismissReason, string> = {
  wrong: 'It’s wrong',
  'doesnt-matter': 'It doesn’t matter',
  'out-of-scope': 'Out of scope',
}

const STATUS_LABELS: Record<StatusEvent, string> = {
  'still-there': 'Still there',
  addressed: 'Addressed',
  gone: 'Gone',
  'seen-again': 'Seen again',
  worse: 'Worse',
}

/** Addressed and Dismissed need nothing more, so they start folded. */
export const foldedByDefault = (section: FindingSection) => section === 'addressed' || section === 'dismissed'

const FIXED_LATER = 'Later reviews tell you when it’s fixed.'

/** The sections that have findings, in order, each with its findings sorted. */
export function findingSections(findings: readonly Finding[]): { section: FindingSection; findings: Finding[] }[] {
  const sorted = sortFindings(findings)

  return SECTIONS.map(section => ({
    section,
    findings: sorted.filter(finding => sectionOf(finding) === section),
  })).filter(({ findings: inSection }) => inSection.length > 0)
}

/** The findings `j` and `k` step through: section order, folded sections left out. */
export function findingOrder(findings: readonly Finding[], folded: (section: FindingSection) => boolean): Finding[] {
  return findingSections(findings)
    .filter(({ section }) => !folded(section))
    .flatMap(({ findings: inSection }) => inSection)
}

/** "Found at 4f2a1c9", or in the viewer's checkout, whose snapshot was never pushed. */
export const foundLine = ({ found }: Finding): string =>
  found.own ? 'Found in your checkout' : `Found at ${shortSha(found.head)}`

/** "Addressed at 9be012a": what a later review saw, at the head it read. */
export const statusLine = (entry: StatusEntry): string => `${STATUS_LABELS[entry.event]} at ${shortSha(entry.head)}`

/** The later review's entry that moved it to Addressed, with the code that addressed it. */
export function addressedBy(finding: Finding): StatusEntry | null {
  if (sectionOf(finding) !== 'addressed') return null

  return finding.history.findLast(entry => entry.event === 'addressed' || entry.event === 'gone') ?? null
}

/** "server/export.ts:20": the first region's path and first line. */
function firstPlace(finding: Finding): string {
  const first = finding.regions[0]
  return first ? pathWithLines(first.path, { start: first.start, end: first.start }) : ''
}

/** What the handoff became, for the row. */
function agreedLabel(handoff: Handoff | null, state: HandoffState): string {
  if (handoff?.kind === 'comment' && state === 'draft') return 'Draft comment'
  if (handoff?.kind === 'comment' && state === 'sent') return 'You commented'
  if (handoff?.kind === 'reply' && state === 'draft') return 'Draft reply'
  if (handoff?.kind === 'reply' && state === 'sent') return 'You replied'
  return 'Agreed'
}

/** What the row says before the place, or null for one to check that has nothing to add. */
function rowLabel(finding: Finding, handoff: HandoffState): string | null {
  const { decision } = finding
  const last = lastStatus(finding)

  switch (sectionOf(finding)) {
    case 'agreed':
      return agreedLabel(decision?.kind === 'agreed' ? decision.handoff : null, handoff)
    case 'dismissed': {
      const reason = decision?.kind === 'dismissed' && decision.reason ? REASON_LABELS[decision.reason] : 'Dismissed'
      return last?.event === 'seen-again' ? `${reason} · seen again` : reason
    }
    case 'addressed': {
      const verb = last?.event === 'gone' ? 'Gone' : 'Addressed'
      return last ? `${verb} at ${shortSha(last.head)}` : verb
    }
    case 'to-check':
      return last?.event === 'worse' ? 'Worse since you dismissed it' : null
  }
}

/** A row's second line: "server/export.ts:20", "Draft comment · …", "It’s wrong · seen again · …". */
export function rowDetail(finding: Finding, handoff: HandoffState): string {
  const label = rowLabel(finding, handoff)
  const place = firstPlace(finding)

  return label ? `${label} · ${place}` : place
}

/** The row's mark, or null for one to check: those have nothing decided yet. */
export function rowMark(finding: Finding, handoff: HandoffState): FindingMark | null {
  const section = sectionOf(finding)
  if (section === 'to-check') return null
  if (section === 'agreed' && handoff === 'draft') return 'draft'
  return section
}

/** "3m", or "<1m" in its first minute: a review takes minutes, so seconds would only flicker. */
function minutesSince(startedAt: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(startedAt)) / 60_000)
  return minutes < 1 ? '<1m' : `${minutes}m`
}

/** The line on top of the findings: "Agent is reviewing · 3m", "Thorough · 4f2a1c9 · 12m ago". */
export function reviewLine(review: Review, now: number): string {
  const { typeName } = review

  switch (review.status) {
    case 'running':
      return `Agent is reviewing · ${minutesSince(review.startedAt, now)}`
    case 'done': {
      // A snapshot of the viewer's checkout was never pushed, so its SHA would name nothing they know.
      const read = review.own ? 'your checkout' : shortSha(review.head)
      return `${typeName} · ${read} · ${agoText(review.endedAt ?? review.startedAt, now)}`
    }
    case 'failed':
      return `${typeName} · stopped without finishing`
    case 'stopped':
      return `${typeName} · stopped`
    case 'interrupted':
      return `${typeName} · interrupted`
  }
}

/** "Didn’t cover …": what the newest finished review says it left out, or null when it covered everything. */
export function notCoveredLine(reviews: readonly Review[]): string | null {
  const notCovered = newestReview(reviews.filter(review => review.finished !== null))?.finished?.notCovered
  return notCovered ? `Didn’t cover ${notCovered}` : null
}

function agreedLine(handoff: Handoff | null, state: HandoffState): string {
  switch (handoff?.kind) {
    case 'terminal':
      return handoff.herdr
        ? 'Agreed. Opened in Herdr.'
        : 'Agreed. Copied, paste in your terminal to continue the review there.'
    case 'copy':
      return 'Agreed. Copied for your agent.'
    case 'comment':
      return state === 'sent' ? `Agreed, and you commented. ${FIXED_LATER}` : `Agreed. ${FIXED_LATER}`
    case 'reply':
      return state === 'sent' ? `Agreed, and you replied. ${FIXED_LATER}` : `Agreed. ${FIXED_LATER}`
    default:
      return `Agreed. ${FIXED_LATER}`
  }
}

/** The footer's line after a decision, or null while it's to check or addressed. */
export function decisionLine(finding: Finding, handoff: HandoffState): string | null {
  const { decision } = finding

  switch (sectionOf(finding)) {
    case 'agreed':
      return agreedLine(decision?.kind === 'agreed' ? decision.handoff : null, handoff)
    case 'dismissed':
      return 'Moved to Dismissed. Later reviews won’t raise it again.'
    default:
      return null
  }
}

/** Whether the viewer has a thread on these lines: their comment went out. */
export function viewerCommentedOn(
  views: readonly ThreadView[],
  viewer: string,
  path: string,
  place: CommentPlace,
): boolean {
  const lines = sideLines(place)

  return views.some(view => {
    if (view.thread.path !== path || !sameLogin(view.messages[0]?.actor?.login, viewer)) return false

    const commented = placeOf(view.thread)
    if (!lines) return commented?.subject === 'file'

    const theirs = sideLines(commented)
    return theirs !== null && theirs.side === lines.side && theirs.start <= lines.end && lines.start <= theirs.end
  })
}

/** Whether the viewer wrote in the thread after `since`. */
export function viewerRepliedIn(view: ThreadView | null, viewer: string, since: string): boolean {
  return view?.messages.some(message => sameLogin(message.actor?.login, viewer) && message.at > since) ?? false
}
