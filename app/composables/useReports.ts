import { shallowReadonly, shallowRef, watch } from 'vue'
import type { GitHubNames } from '@core/agents/answer'
import { itemForAgent } from '@core/agents/itemText'
import type { CodeLines, LinesCode } from '@core/agents/references'
import {
  awaitsYou,
  isIn,
  nextKey,
  toggleAnswer,
  withDraft,
  withNote,
  type DraftRef,
  type Item,
  type ItemAnswer,
  type Report,
} from '@core/agents/reports'
import { repoOfPrKey, type PullRequest } from '@core/domain/types'
import { nowIso } from '~/lib/time'
import { useWorkspace } from './useWorkspace'
import { codeAt } from './workspace/history'
import { services, whenReady } from './workspace/services'

/** What a report and an item are found by. */
interface PrAndKey {
  prKey: string
  key: string
}

/** Both in the order they were first reported, on each PR. */
const reports = shallowRef<readonly Report[]>([])
const items = shallowRef<readonly Item[]>([])
/** Of deleted reports and items, so `nextKeyOn` never gives one out again. */
let usedKeys: PrAndKey[] = []

const sameAs = (record: PrAndKey) => (other: PrAndKey) => other.prKey === record.prKey && other.key === record.key

const reportsOf = (prKey: string) => reports.value.filter(report => report.prKey === prKey)

const itemsOf = (prKey: string) => items.value.filter(item => item.prKey === prKey)

const reportOf = (prKey: string, key: string) => reports.value.find(sameAs({ prKey, key })) ?? null

const itemOf = (prKey: string, key: string) => items.value.find(sameAs({ prKey, key })) ?? null

const needsYouCount = (prKey: string) => itemsOf(prKey).filter(awaitsYou).length

/** It's taken once a report or an item is saved with it. */
function nextKeyOn(prKey: string, prefix: 'r' | 'i'): string {
  const onPr = [...reports.value, ...items.value, ...usedKeys].filter(record => record.prKey === prKey)

  return nextKey(
    prefix,
    onPr.map(({ key }) => key),
  )
}

/** In its place if it was there, else as the newest. */
function withRecord<T extends PrAndKey>(records: readonly T[], record: T): T[] {
  const isSame = sameAs(record)

  return records.some(isSame) ? records.map(other => (isSame(other) ? record : other)) : [...records, record]
}

/**
 * In memory before anything is awaited, so its key is taken at once. If storing it fails, whoever saved it gets the
 * error, and it stays in memory for this session. The next save of it stores all of it.
 */
async function saveReport(report: Report) {
  reports.value = withRecord(reports.value, report)
  await services().store.saveReport(report)
}

/** As `saveReport`. */
async function saveItem(item: Item) {
  items.value = withRecord(items.value, item)
  await services().store.saveItem(item)
}

/** Changes the item as it is now, which an agent may have changed since it was read. Nothing once it's gone. */
async function changeItem({ prKey, key }: Item, edit: (item: Item) => Item) {
  const current = itemOf(prKey, key)
  if (current) await saveItem(edit(current))
}

/** The same answer again takes it back. */
const answer = (item: Item, kind: ItemAnswer['kind']) =>
  changeItem(item, current => toggleAnswer(current, kind, nowIso()))

const setNote = (item: Item, note: string) => changeItem(item, current => withNote(current, note))

/** Agrees with the item too, unless it was answered since it was as given. */
const setDraft = (item: Item, draft: DraftRef) =>
  changeItem(item, current => withDraft(current, draft, item.answer, nowIso()))

async function markRead({ prKey, key }: Report) {
  const current = reportOf(prKey, key)
  if (current) await saveReport({ ...current, readAt: nowIso() })
}

/** With its items. Out of memory first, so an agent still at work can't add to it meanwhile. */
async function remove(report: Report) {
  const { prKey, key } = report
  const itsItems = items.value.filter(item => isIn(item, report))

  usedKeys = [...usedKeys, report, ...itsItems].map(({ prKey, key }) => ({ prKey, key }))
  reports.value = reports.value.filter(other => !sameAs(report)(other))
  items.value = items.value.filter(item => !itsItems.includes(item))
  await services().store.deleteReport(prKey, key)
}

/** The item for an agent's prompt, with the code it points at as its agent read it. */
async function textForAgent(item: Item, pr: Pick<PullRequest, 'repo' | 'number'>): Promise<string> {
  const { code, references } = item
  const read = references
    .filter(reference => reference.kind === 'lines')
    .map(async lines => [lines, code && (await codeAt(pr.repo, code, lines))] as const)
  const codes = new Map<CodeLines, LinesCode | null>(await Promise.all(read))

  return itemForAgent(item, pr, lines => codes.get(lines) ?? null)
}

/** What the PR's comments and items are called in a comment on GitHub. */
const gitHubNames = (prKey: string): GitHubNames => ({
  urlOf: threadKey => useWorkspace().findThread(threadKey)?.thread.url ?? null,
  titleOf: itemKey => itemOf(prKey, itemKey)?.title ?? null,
})

/** Puts these in place of what's in memory, without storing them. For stories. */
export function setReports(seededReports: readonly Report[], seededItems: readonly Item[]) {
  reports.value = seededReports
  items.value = seededItems
  usedKeys = []
}

/** The store drops them along with a repo. */
function forgetOthers(followed: readonly string[]) {
  const isFollowed = ({ prKey }: PrAndKey) => followed.includes(repoOfPrKey(prKey))

  reports.value = reports.value.filter(isFollowed)
  items.value = items.value.filter(isFollowed)
  usedKeys = usedKeys.filter(isFollowed)
}

async function load() {
  const { store } = services()
  ;[reports.value, items.value, usedKeys] = await Promise.all([
    store.listReports(),
    store.listItems(),
    store.listUsedKeys(),
  ])
  watch(useWorkspace().repos, forgetOthers)
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(load)
}

/** What agents reported on each PR, and the user's answers. It knows nothing of runs or questions. */
export function useReports() {
  init()
  return {
    reports: shallowReadonly(reports),
    items: shallowReadonly(items),
    reportsOf,
    itemsOf,
    reportOf,
    itemOf,
    nextKeyOn,
    saveReport,
    saveItem,
    answer,
    setNote,
    setDraft,
    markRead,
    needsYouCount,
    remove,
    textForAgent,
    gitHubNames,
  }
}
