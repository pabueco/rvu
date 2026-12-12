import {
  agree,
  dismiss,
  sectionOf,
  sortFindings,
  undoDecision,
  withReason,
  type DismissReason,
  type Finding,
  type FindingSection,
  type Handoff,
} from '@core/agents/findings'
import { commentPlace, commentText, findingForAgent, findingsForAgent, type RegionCode } from '@core/agents/findingText'
import type { Region } from '@core/agents/regions'
import { clipPatch } from '@core/domain/diffHunk'
import { isAuthor } from '@core/domain/roles'
import type { PullRequest } from '@core/domain/types'
import { collapseKeys } from '@core/views/collapseKeys'
import {
  findingOrder,
  foldedByDefault,
  viewerCommentedOn,
  viewerRepliedIn,
  type HandoffState,
} from '@core/views/findingList'
import { stepItem } from '@core/views/navigation'
import { nowIso } from '~/lib/time'
import { agentSegmentPreference } from './preferences/settings'
import { useCollapsed } from './useCollapsed'
import { useCopy } from './useCopy'
import { useDrafts } from './useDrafts'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { historyOf } from './workspace/history'
import { services, whenReady } from './workspace/services'

const { setAgentSegment } = usePreferences()

const findings = shallowRef<Finding[]>([])
/** One for the whole app: the finding Agent › Findings shows. */
const selectedKey = ref<string | null>(null)

const isOf = (prKey: string, key: string) => (finding: Finding) => finding.prKey === prKey && finding.key === key

const findingOf = (prKey: string, key: string) => findings.value.find(isOf(prKey, key)) ?? null

const findingsOf = (prKey: string) => findings.value.filter(finding => finding.prKey === prKey)

const toCheckCount = (prKey: string) => findingsOf(prKey).filter(finding => sectionOf(finding) === 'to-check').length

/** In memory at once, so a key taken by `nextKey` is taken before anything is awaited. Kept in the order reported. */
async function save(finding: Finding) {
  const same = isOf(finding.prKey, finding.key)
  const known = findings.value.some(same)
  findings.value = known ? findings.value.map(other => (same(other) ? finding : other)) : [...findings.value, finding]
  await services().store.saveFinding(finding)
}

/** Changes the finding as it is now, which a review may have changed since it was read. Null once it's gone. */
async function change(prKey: string, key: string, edit: (finding: Finding) => Finding): Promise<Finding | null> {
  const finding = findingOf(prKey, key)
  if (!finding) return null

  const changed = edit(finding)
  await save(changed)
  return changed
}

/** Changes it as it is now, then opens the section it's in, so it stays in view where it went. */
async function decide(finding: Finding, edit: (current: Finding) => Finding) {
  const changed = await change(finding.prKey, finding.key, edit)
  if (changed) useCollapsed().expand(collapseKeys.findingSection(sectionOf(changed), changed.prKey))
}

/** Toggles: the same decision again undoes it. */
const toggleAgree = (finding: Finding) =>
  decide(finding, current =>
    current.decision?.kind === 'agreed' ? undoDecision(current) : agree(current, nowIso(), null),
  )

const toggleDismiss = (finding: Finding) =>
  decide(finding, current =>
    current.decision?.kind === 'dismissed' ? undoDecision(current) : dismiss(current, nowIso()),
  )

/** A comment it handed off to stays: it's the viewer's own writing. */
const undo = (finding: Finding) => decide(finding, undoDecision)

/** Agrees, saying where the finding went from here. */
const agreeWith = (finding: Finding, handoff: Handoff) => decide(finding, current => agree(current, nowIso(), handoff))

async function setReason(finding: Finding, reason: DismissReason | null, note: string) {
  await change(finding.prKey, finding.key, current => withReason(current, reason, note))
}

function prOf(prKey: string): PullRequest {
  const pr = useWorkspace().snapshots.value.get(prKey)?.pr
  if (!pr) throw new Error('That PR isn’t stored any more.')
  return pr
}

/** The file's patch between the commits the finding was found at. */
async function patchOf(repo: string, { found }: Finding, path: string): Promise<string | null> {
  const files = await historyOf(repo).diff(found.base, found.head)
  return files.find(file => file.path === path)?.patch ?? null
}

/** A reply in the thread the finding repeats, else a new comment on its first region. Nothing goes to GitHub. */
async function startComment(finding: Finding): Promise<Handoff> {
  const text = commentText(finding)
  const { threadKey } = finding
  if (threadKey) {
    const view = useWorkspace().findThread(threadKey)
    if (!view) throw new Error('That thread isn’t there any more.')
    await useDrafts().appendToReply(view, text)
    return { kind: 'reply', threadKey }
  }

  // A finding has at least one region.
  const first = finding.regions[0]!
  const pr = prOf(finding.prKey)
  const place = commentPlace(first, await patchOf(pr.repo, finding, first.path))
  // At the head the review read, where the place's lines are: the draft goes out against it if the PR moved on.
  const draftKey = await useDrafts().startNewComment(pr, first.path, place, text, finding.found.head)
  return { kind: 'comment', draftKey, path: first.path, place }
}

/** Agrees and drafts a comment on the first region, or a reply in its linked thread. Again, undoes; the draft stays. */
async function toggleComment(finding: Finding) {
  const handoff = finding.decision?.kind === 'agreed' ? finding.decision.handoff : null
  if (handoff?.kind === 'comment' || handoff?.kind === 'reply') return undo(finding)

  await agreeWith(finding, await startComment(finding))
}

/** Derived, never stored: the draft is the viewer's to send or drop, and GitHub has what went out. */
function handoffState(finding: Finding): HandoffState {
  const { decision } = finding
  const handoff = decision?.kind === 'agreed' ? decision.handoff : null
  if (!decision || (handoff?.kind !== 'comment' && handoff?.kind !== 'reply')) return 'none'

  const { drafts } = useDrafts()
  const { viewer, threads, findThread } = useWorkspace()
  const login = viewer.value?.login
  if (handoff.kind === 'comment') {
    if (drafts.value.has(handoff.draftKey)) return 'draft'
    const views = threads.value.filter(view => view.pr.key === finding.prKey)
    return login && viewerCommentedOn(views, login, handoff.path, handoff.place) ? 'sent' : 'none'
  }

  if (drafts.value.has(handoff.threadKey)) return 'draft'
  return login && viewerRepliedIn(findThread(handoff.threadKey), login, decision.at) ? 'sent' : 'none'
}

/** As `AgentSnippet` shows it: the diff clipped to it when the PR changed it, else its lines. Null when unreadable. */
async function regionCode(repo: string, finding: Finding, region: Region): Promise<RegionCode | null> {
  try {
    if (region.changed) {
      const patch = await patchOf(repo, finding, region.path)
      const hunk = patch && clipPatch(patch, region.at === 'head' ? 'new' : 'old', region.start, region.end)
      // Lines picked in the diff's expanded context are in no hunk.
      if (hunk) return { kind: 'diff', text: hunk }
    }

    const text = await historyOf(repo).fileText(region.commit, region.path)
    if (text === null) return null

    const lines = text.split('\n').slice(region.start - 1, region.end)
    return { kind: 'code', text: lines.join('\n') }
  } catch {
    // The checkout is gone, or the commit isn't served any more: the finding goes without its code.
    return null
  }
}

async function textForAgent(finding: Finding, pr: PullRequest): Promise<string> {
  const read = finding.regions.map(async region => [region, await regionCode(pr.repo, finding, region)] as const)
  const codes = new Map(await Promise.all(read))
  return findingForAgent(finding, pr, region => codes.get(region) ?? null)
}

/** On the viewer's own PR it also agrees: the agent it goes to is there to fix it. */
async function copyForAgent(finding: Finding) {
  const pr = prOf(finding.prKey)
  const copied = await useCopy()(await textForAgent(finding, pr), 'finding for an agent', { showText: false })

  const viewer = useWorkspace().viewer.value
  if (copied && viewer && isAuthor(pr, viewer)) await agreeWith(finding, { kind: 'copy' })
}

async function copyAgreedForAgent(prKey: string) {
  const pr = prOf(prKey)
  const agreed = sortFindings(findingsOf(prKey).filter(finding => sectionOf(finding) === 'agreed'))
  const texts = await Promise.all(agreed.map(finding => textForAgent(finding, pr)))
  await useCopy()(findingsForAgent(texts), 'agreed findings for an agent', { showText: false })
}

/** The current PR's findings, as the list orders them. */
const prFindings = computed(() => {
  const prKey = useWorkspace().currentPr.value?.key
  return prKey ? sortFindings(findingsOf(prKey)) : []
})

const selectedFinding = computed(() => prFindings.value.find(finding => finding.key === selectedKey.value) ?? null)

const isFolded = (prKey: string, section: FindingSection) =>
  useCollapsed().isCollapsed(collapseKeys.findingSection(section, prKey), foldedByDefault(section))

const toggleSection = (prKey: string, section: FindingSection) =>
  useCollapsed().toggle(collapseKeys.findingSection(section, prKey), foldedByDefault(section))

/** `j` and `k`: through the findings in view, as the list shows them. */
function step(direction: 1 | -1) {
  const prKey = useWorkspace().currentPr.value?.key
  if (!prKey) return

  const inView = findingOrder(prFindings.value, section => isFolded(prKey, section))
  const next = stepItem(
    { items: inView, keyOf: finding => finding.key, currentKey: selectedKey.value, lastIndex: 0 },
    direction,
  )
  if (next) selectedKey.value = next.key
}

/** From a notification or a link: Agent › Findings on its PR, with it selected. */
export function openFinding(prKey: string, key: string) {
  const { openPr, prTab } = useWorkspace()
  openPr(prKey)
  prTab.value = 'agent'
  void setAgentSegment('findings')
  selectedKey.value = key
}

/** Puts these in place of the findings in memory, without storing them. For stories. */
export function setFindings(seeded: Finding[]) {
  findings.value = seeded
}

async function load() {
  findings.value = await services().store.listFindings()
  await agentSegmentPreference.load()

  // A PR's findings open on the first one to check, and so does losing the one shown.
  watch(
    [prFindings, selectedKey],
    ([list, selected]) => {
      if (list.some(finding => finding.key === selected)) return
      const firstToCheck = list.find(finding => sectionOf(finding) === 'to-check')
      selectedKey.value = (firstToCheck ?? list[0])?.key ?? null
    },
    { immediate: true },
  )
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(load)
}

/** What reviews found on each PR, and the one Agent › Findings shows. */
export function useAgentFindings() {
  init()
  return {
    findings: shallowReadonly(findings),
    prFindings,
    selectedKey,
    selectedFinding,
    findingOf,
    findingsOf,
    toCheckCount,
    isFolded,
    toggleSection,
    step,
    add: save,
    change,
    handoffState,
    toggleAgree,
    toggleDismiss,
    toggleComment,
    setReason,
    undo,
    agreeWith,
    copyForAgent,
    copyAgreedForAgent,
  }
}
