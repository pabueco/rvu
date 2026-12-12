import { isUnread, lastActivity, type Conversation } from '../agents/conversation'
import { subjectLabel } from '../agents/subject'
import type { ThreadView } from '../domain/threadView'

export interface QuestionRow {
  id: string
  question: string
  about: string
  unread: boolean
  at: string
}

/** The conversations as rows, the one with the newest activity first. */
export function questionRows(
  conversations: readonly Conversation[],
  threadOf: (key: string) => ThreadView | null,
): QuestionRow[] {
  return conversations
    .map(conversation => {
      const { subject } = conversation

      return {
        id: conversation.id,
        question: conversation.turns[0]?.question ?? '',
        about: subjectLabel(subject, subject.kind === 'thread' ? threadOf(subject.threadKey) : null),
        unread: isUnread(conversation),
        at: lastActivity(conversation),
      }
    })
    .sort((a, b) => b.at.localeCompare(a.at))
}
