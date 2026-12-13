import {
  earlierNamed,
  linkedThread,
  markAddressed,
  newFinding,
  nextKey,
  sectionOf,
  type ReviewPoint,
} from '@core/agents/findings'
import { toolReply, type ToolCall, type ToolReply } from '@core/agents/mcp'
import { checkPart, generatedPaths, mapDoneReply, uncoveredLines } from '@core/agents/partChecks'
import { parsePart, type Part, type PartInput } from '@core/agents/parts'
import { checkRegions, type Region, type RegionInput } from '@core/agents/regions'
import { withFinish, withMapped, withPart, withVerdict, type Review, type ThreadVerdict } from '@core/agents/review'
import {
  checkAddressed,
  checkFindingRegions,
  checkVerdictThread,
  parseAddressed,
  parseFinding,
  parseFinish,
  parseVerdict,
} from '@core/agents/reviewTools'
import type { ReviewScope, ReviewType } from '@core/agents/reviewType'
import { nowIso } from '~/lib/time'
import { useAgentFindings } from './useAgentFindings'
import { useAgentRuns, type RunSetup } from './useAgentRuns'
import { useWorkspace } from './useWorkspace'

// What a review's agent reports through its tools, checked and recorded on the review and its findings.

/** What a running review's tool calls need: which review, of which type, read at which commits. */
export interface ReviewRun {
  reviewId: string
  type: ReviewType
  scope: ReviewScope
  setup: RunSetup
}

/** The reviews as useAgentReviews keeps them, which the handlers read and change. */
export interface ReviewRecords {
  find(id: string): Review | null
  /** Changes the review as it is now. Null once it's gone. */
  change(id: string, edit: (review: Review) => Review): Promise<Review | null>
}

const runs = useAgentRuns()
const findings = useAgentFindings()

const threadsOf = (prKey: string) => useWorkspace().threads.value.filter(view => view.pr.key === prKey)

/** Where the review reads the code: its own base and head, never the PR's newer ones. */
const pointOf = ({ reviewId, type, setup }: ReviewRun): ReviewPoint => ({
  reviewId,
  typeName: type.name,
  base: setup.base,
  head: setup.head,
  own: setup.own,
  at: nowIso(),
})

const refuse = (text: string): ToolReply => ({ text, isError: true })

/** Answers a tool call of the review's run. */
export async function reviewCall(run: ReviewRun, call: ToolCall, reviews: ReviewRecords): Promise<ToolReply> {
  switch (call.tool) {
    case 'report_part':
      return reportPart(run, call.arguments, reviews)
    case 'map_done':
      return mapDone(run, reviews)
    case 'report_finding':
      return reportFinding(run, call.arguments)
    case 'mark_addressed':
      return markFindingAddressed(run, call.arguments)
    case 'check_thread':
      return checkThread(run, call.arguments, reviews)
    case 'finish_review':
      return finishReview(run, call.arguments, reviews)
    default:
      return refuse(`Unknown tool ${call.tool}.`)
  }
}

async function reportPart(run: ReviewRun, args: unknown, reviews: ReviewRecords): Promise<ToolReply> {
  const parsed = parsePart(args)
  if (!parsed.ok) return refuse(parsed.error)

  const input = parsed.value
  // Changes, then each move's two sides, so the checked regions split back by position.
  const regions: RegionInput[] = [...input.changes, ...input.moves.flatMap(move => [move.from, move.to])]
  const sourceOf = await runs.readRegions(run.setup, regions)
  const checked = checkRegions(regions, sourceOf)
  if (!checked.ok) return refuse(checked.errors.join('\n'))

  const review = reviews.find(run.reviewId)
  if (!review) return refuse('This review is over.')

  const part = withCheckedRegions(input, checked.regions)
  const problems = checkPart(part)
  if (problems.length > 0) return refuse(problems.join('\n'))

  const { review: withNew, replaced } = withPart(review, part)
  // Once mapped, the coverage follows the parts, so what map_done said never goes stale.
  const mapped = withNew.mapped && { ...withNew.mapped, uncovered: uncoveredLines(run.setup.files, withNew.parts) }
  await reviews.change(run.reviewId, () => (mapped ? withMapped(withNew, mapped) : withNew))
  return toolReply(checked, `${replaced ? 'Replaced' : 'Recorded'} ${part.id}.`)
}

/** The part as reported, with its regions as checked, which come in the order reportPart read them. */
function withCheckedRegions(input: PartInput, checked: Region[]): Part {
  const changes = checked.slice(0, input.changes.length)
  const sides = checked.slice(input.changes.length)
  const moves = input.moves.map((move, index) => ({ ...move, from: sides[index * 2]!, to: sides[index * 2 + 1]! }))

  return { ...input, changes, moves }
}

async function mapDone(run: ReviewRun, reviews: ReviewRecords): Promise<ToolReply> {
  const parts = reviews.find(run.reviewId)?.parts ?? []
  if (parts.length === 0) return refuse('Report the parts first, with report_part.')

  const { files } = run.setup
  const mapped = { uncovered: uncoveredLines(files, parts), generated: generatedPaths(files) }
  await reviews.change(run.reviewId, review => withMapped(review, mapped))
  return { text: mapDoneReply(mapped.uncovered), isError: false }
}

async function reportFinding(run: ReviewRun, args: unknown): Promise<ToolReply> {
  const parsed = parseFinding(args, run.type.kinds)
  if (!parsed.ok) return refuse(parsed.error)

  const input = parsed.value
  const checked = checkFindingRegions(input.regions, await runs.readRegions(run.setup, input.regions))
  if (!checked.ok) return refuse(checked.errors.join('\n'))

  const prKey = run.setup.pr.key
  const named = earlierNamed(input.sameAs, earlierOf(run))
  if (!named.ok) return refuse(named.error)
  if (named.finding) return { text: `That's ${named.finding.key}, on the list already: nothing added.`, isError: false }

  const at = nextKey(findings.findingsOf(prKey))
  const threadKey = linkedThread(input.thread, threadsOf(prKey))
  await findings.add(newFinding({ ...input, regions: checked.regions }, { prKey, ...at }, pointOf(run), threadKey))
  return toolReply(checked, `Recorded as ${at.key}.`)
}

/** What earlier reviews found and nobody settled: what findings.json lists. Two findings of one review are two problems. */
const earlierOf = (run: ReviewRun) =>
  findings
    .findingsOf(run.setup.pr.key)
    .filter(finding => finding.found.reviewId !== run.reviewId && sectionOf(finding) !== 'addressed')

async function markFindingAddressed(run: ReviewRun, args: unknown): Promise<ToolReply> {
  const parsed = parseAddressed(args)
  if (!parsed.ok) return refuse(parsed.error)

  const prKey = run.setup.pr.key
  const input = parsed.value
  const problem = checkAddressed(input.key, key => {
    const finding = findings.findingOf(prKey, key)
    return finding && finding.found.reviewId !== run.reviewId ? sectionOf(finding) : null
  })
  if (problem) return refuse(problem)

  const checked = checkRegions(input.regions, await runs.readRegions(run.setup, input.regions))
  if (!checked.ok) return refuse(checked.errors.join('\n'))

  const update = { note: input.note, regions: checked.regions }
  await findings.change(prKey, input.key, finding => markAddressed(finding, update, pointOf(run)))
  return toolReply(checked, `Marked ${input.key} addressed.`)
}

async function checkThread(run: ReviewRun, args: unknown, reviews: ReviewRecords): Promise<ToolReply> {
  const parsed = parseVerdict(args)
  if (!parsed.ok) return refuse(parsed.error)

  const input = parsed.value
  const threads = threadsOf(run.setup.pr.key)
  const problem = checkVerdictThread(input.thread, threads)
  if (problem) return refuse(problem)

  const checked = checkRegions(input.regions, await runs.readRegions(run.setup, input.regions))
  if (!checked.ok) return refuse(checked.errors.join('\n'))

  const verdict: ThreadVerdict = {
    threadKey: input.thread,
    verdict: input.verdict,
    reason: input.reason,
    regions: checked.regions,
    at: nowIso(),
  }
  await reviews.change(run.reviewId, review => withVerdict(review, verdict))
  return toolReply(checked, 'Verdict recorded.')
}

async function finishReview(run: ReviewRun, args: unknown, reviews: ReviewRecords): Promise<ToolReply> {
  const parsed = parseFinish(args)
  if (!parsed.ok) return refuse(parsed.error)

  await reviews.change(run.reviewId, review => withFinish(review, parsed.value))
  return { text: 'Review finished. You can stop now.', isError: false }
}
