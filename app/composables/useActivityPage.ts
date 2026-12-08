import {
  buildActivity,
  flatLines,
  type ActivityEntry,
  type ActivityStack,
  type FollowedSubject,
} from '@core/views/activity'
import { lineTarget, type ActivityComment, type ActivityLine } from '@core/views/activityLines'
import { stepItem } from '@core/views/navigation'
import { local, repos, selection, snapshots, viewer } from './workspace/state'
import { openInPrView, openPr, openStack, select } from './workspace/navigation'
import { findThread, policy, roleOf, stackLookup, stackViews } from './workspace/views'

const MINUTE_MS = 60_000

const clock = ref(new Date())
let ticking = false

/** Keeps the page's "now" current. One interval for every caller, started when first used. */
function startClock() {
  if (ticking) return
  ticking = true
  // The ref was set at import, which may be long ago.
  clock.value = new Date()
  setInterval(() => (clock.value = new Date()), MINUTE_MS)
}

/** The page only uses "now" to find today, so it moves when the Mac's day does, not with every tick. */
const today = computed<Date>(previous =>
  previous && previous.toDateString() === clock.value.toDateString() ? previous : clock.value,
)

const earlierDays = ref(0)
const cursor = ref<string | null>(null)
let lastIndex = 0
/** Entries folded to their headline. Kept for the session, so coming back finds them as left. */
const collapsedEntries = ref(new Set<string>())

const { activityRepo, activityFilter, activityPeople, activityCategories, activitySeenAt, setActivitySeenAt } =
  usePreferences()

/** Looked up per line, so it's built once rather than scanning every stack each time. */
const stackByPr = computed(() => {
  const byPr = new Map<string, ActivityStack>()
  for (const stack of [...stackViews.value.values()].flat()) {
    const lookup = stackLookup(stack)
    for (const prKey of lookup.prKeys) byPr.set(prKey, lookup)
  }
  return byPr
})

/** The picked repo while it's still one of the repos. */
const repo = computed(() =>
  activityRepo.value && repos.value.includes(activityRepo.value) ? activityRepo.value : null,
)

const followed = computed<FollowedSubject | null>(() => {
  const current = selection.value
  if (current.kind !== 'activity' || !current.follow) return null

  const { kind, prKey } = current.follow
  const stack = kind === 'stack' ? stackByPr.value.get(prKey) : undefined
  // A stack that has since dissolved is followed as its PR.
  return stack ? { kind: 'stack', stack } : { kind: 'pr', prKey }
})

const page = computed(() =>
  buildActivity({
    snapshots: [...snapshots.value.values()],
    stackOf: prKey => stackByPr.value.get(prKey) ?? null,
    roleOf: roleOf.value,
    // Nothing to show before the viewer is known.
    viewer: viewer.value ?? { login: '', teams: [] },
    local: local.value,
    policy: policy.value,
    filters: {
      repo: repo.value,
      role: activityFilter.value,
      people: activityPeople.value,
      categories: activityCategories.value,
    },
    follow: followed.value,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    now: today.value,
    earlierDays: earlierDays.value,
    seenAt: activitySeenAt.value,
  }),
)

const entries = computed(() => page.value.days.flatMap(day => day.entries))

/** Following one PR, its lines read under each day, like its thread, rather than as entries on a rail. */
const flat = computed(() => followed.value?.kind === 'pr')

/** The followed PR's lines in the order the page lists them, newest first. */
const followedLines = computed(() => (flat.value ? page.value.days.flatMap(flatLines) : []))

/** What J, K and Enter move through: the followed PR's lines, else the entries. */
const stops = computed<{ key: string }[]>(() => (flat.value ? followedLines.value : entries.value))

/** Opens a thread at one message in PR view, or the PR itself when the thread is gone. */
function openThreadAt(prKey: string, threadKey: string, messageId: string | undefined) {
  const view = findThread(threadKey)
  if (view) void openInPrView(view, { messageId })
  else openPr(prKey)
}

function step(direction: 1 | -1) {
  const next = stepItem({ items: stops.value, keyOf: stop => stop.key, currentKey: cursor.value, lastIndex }, direction)
  if (!next) return
  cursor.value = next.key
  lastIndex = stops.value.indexOf(next)
}

/** A PR or stack in its own view. A merged or closed PR has its page too. */
function openSubject(subject: FollowedSubject) {
  if (subject.kind === 'stack') openStack(subject.stack.prKeys[0]!)
  else openPr(subject.prKey)
}

/** The entry, or one of its PRs, in its own view. J and K start from the entry on coming back. */
function openEntry(entry: ActivityEntry, subject: FollowedSubject = entry.subject) {
  cursor.value = entry.key
  openSubject(subject)
}

function openHighlighted() {
  if (flat.value) {
    const line = followedLines.value.find(l => l.key === cursor.value)
    if (line) openLine(line)
    return
  }

  const entry = entries.value.find(e => e.key === cursor.value)
  if (entry) openEntry(entry)
}

/** Highlights what a line was opened from, so coming back shows where the viewer was. */
function markOpened(line: ActivityLine) {
  if (flat.value) {
    cursor.value = line.key
    return
  }

  const holds = (entry: ActivityEntry) =>
    entry.sections.some(section => section.lines.some(other => other.key === line.key))
  cursor.value = entries.value.find(holds)?.key ?? cursor.value
}

function openLine(line: ActivityLine) {
  markOpened(line)
  const { prKey, thread } = lineTarget(line)
  if (thread) openThreadAt(prKey, thread.key, thread.messageId)
  else openPr(prKey)
}

/** A comment's header: its thread at that comment. */
function openComment(line: ActivityLine, comment: ActivityComment) {
  markOpened(line)
  openThreadAt(line.prKey, comment.thread.key, comment.event.id)
}

function follow(entry: ActivityEntry) {
  const { subject } = entry
  const target =
    subject.kind === 'stack'
      ? ({ kind: 'stack', prKey: subject.stack.prKeys[0]! } as const)
      : ({ kind: 'pr', prKey: subject.prKey } as const)
  select({ kind: 'activity', follow: target })
}

function leaveFollow() {
  select({ kind: 'activity' })
}

function toggleCollapsed(key: string) {
  const next = new Set(collapsedEntries.value)
  if (!next.delete(key)) next.add(key)
  collapsedEntries.value = next
}

function showEarlier() {
  earlierDays.value++
}

function moveSeenToNow() {
  void setActivitySeenAt(new Date().toISOString())
}

/** The Activity page: what happened on the viewer's PRs, by day, and the PR or stack it's narrowed to. */
export function useActivityPage() {
  startClock()

  return {
    page,
    followed,
    flat,
    repo,
    earlierDays,
    showEarlier,
    cursor,
    collapsedEntries,
    toggleCollapsed,
    step,
    openHighlighted,
    openSubject,
    openEntry,
    openLine,
    openComment,
    follow,
    leaveFollow,
    moveSeenToNow,
  }
}
