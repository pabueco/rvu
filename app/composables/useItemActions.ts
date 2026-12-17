import { commentPlace, commentTarget, itemForGitHub, type CommentTarget } from '@core/agents/itemText'
import type { CodeLines, CodeVersion } from '@core/agents/references'
import type { DraftRef, Item, Report } from '@core/agents/reports'
import type { PullRequest } from '@core/domain/types'
import type { Draft } from '@core/drafts/drafts'
import { useAgentQuestions } from './useAgentQuestions'
import { useAppDialogs } from './useAppDialogs'
import { useCopy } from './useCopy'
import { useDrafts } from './useDrafts'
import { useReports } from './useReports'
import { useWorkspace } from './useWorkspace'
import { changesIn, historyOf } from './workspace/history'

/** Items whose comment is being drafted, so pressing it again meanwhile doesn't draft a second one. */
const drafting = new Set<string>()

function prOf(prKey: string): PullRequest {
  const pr = useWorkspace().snapshots.value.get(prKey)?.pr
  if (!pr) throw new Error('That PR isn’t stored any more.')
  return pr
}

/** The comment or reply drafted from the item, while it's unsent. A later one in the same thread isn't the item's. */
function draftOf({ draft: started }: Item): Draft | null {
  const draft = started && useDrafts().drafts.value.get(started.threadKey)
  const isSame = draft?.createdAt === started?.createdAt
  return draft && isSame && draft.status !== 'sending' ? draft : null
}

async function draftReply(threadKey: string, text: string): Promise<DraftRef> {
  const view = useWorkspace().findThread(threadKey)
  if (!view) throw new Error('That comment isn’t there any more.')

  const { drafts, appendToReply, flushText } = useDrafts()
  await appendToReply(view, text)
  // An open reply box saves what it took a moment later.
  await flushText(threadKey)
  const draft = drafts.value.get(threadKey)
  if (!draft || draft.status === 'sending')
    throw new Error('Your last reply there is still being sent. Try again then.')

  return draft
}

/** What the item was read at, or the PR as it is now if GitHub doesn't have that. */
async function commentable(pr: PullRequest, code: CodeVersion | null): Promise<Pick<CodeVersion, 'base' | 'head'>> {
  if (code && !code.snapshot) return code

  const history = historyOf(pr.repo)
  await history.ensure([pr.baseOid, pr.headOid])
  return { base: await history.mergeBase(pr.baseOid, pr.headOid), head: pr.headOid }
}

async function draftComment(item: Item, path: string, lines: CodeLines | null, text: string): Promise<DraftRef> {
  const pr = prOf(item.prKey)
  const { base, head } = await commentable(pr, item.code)
  const files = await changesIn(pr.repo, { base, head })
  const file = files.find(file => file.path === path || (lines?.at === 'base' && file.previousPath === path))
  if (!file) throw new Error(`This PR doesn’t change ${path}, so it can’t go there.`)

  const place = lines ? commentPlace(lines, file.patch) : ({ subject: 'file' } as const)
  const { drafts, startNewComment } = useDrafts()
  // At the head its lines are in: the draft goes out against it if the PR moved on.
  const key = await startNewComment(pr, file.path, place, text, head)
  return drafts.value.get(key)!
}

function startDraft(item: Item, target: CommentTarget): Promise<DraftRef> {
  const text = itemForGitHub(item)
  switch (target.kind) {
    case 'reply':
      return draftReply(target.threadKey, text)
    case 'lines':
      return draftComment(item, target.lines.path, target.lines, text)
    case 'file':
      return draftComment(item, target.path, null, text)
  }
}

/**
 * Drafts a comment on what the item points at, or a reply to the comment it's about, and agrees. Nothing goes to
 * GitHub. Again, it opens the draft. Nothing for an item that points at neither.
 */
async function commentOnPr(item: Item) {
  const { openDraft } = useDrafts()
  const unsent = draftOf(item)
  if (unsent) return openDraft(unsent)

  const target = commentTarget(item)
  const id = `${item.prKey}:${item.key}`
  if (!target || drafting.has(id)) return

  drafting.add(id)
  try {
    await useReports().setDraft(item, await startDraft(item, target))
  } finally {
    drafting.delete(id)
  }
}

/** What can be done with an item or a report besides answering it. */
export function useItemActions() {
  const { itemsOf, remove, textForAgent } = useReports()
  const { chatOf, remove: removeChat } = useAgentQuestions()
  const { confirm } = useAppDialogs()
  const copy = useCopy()

  async function copyForAgent(item: Item) {
    await copy(await textForAgent(item, prOf(item.prKey)), 'item for an agent', { showText: false })
  }

  /** With its items and the chats about them, once the viewer said yes. */
  async function deleteReport(report: Report) {
    const sure = await confirm({
      title: 'Delete this report?',
      description: 'Its items, your answers and the chats about them go too.',
      confirm: 'Delete',
      color: 'error',
    })
    if (!sure) return

    // After the question, as an agent may have added to the report meanwhile.
    const chats = itemsOf(report.prKey)
      .filter(item => item.reportKey === report.key)
      .map(item => chatOf(item.prKey, item.key))
      .filter(chat => chat !== null)
    // Started together, so all of it is out of memory before anything is awaited, and nothing can save it again.
    await Promise.all([remove(report), ...chats.map(({ id }) => removeChat(id))])
  }

  return { draftOf, commentOnPr, copyForAgent, deleteReport }
}
