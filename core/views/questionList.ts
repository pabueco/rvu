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

/** A finding's follow-up and an item's chat are shown with what they're about, not among the questions. */
export const isQuestion = ({ subject }: Conversation) => subject.kind !== 'finding' && subject.kind !== 'item'

/** The conversations as rows, in the order given: `newestFirst`, which stepping follows too. */
export function questionRows(
  conversations: readonly Conversation[],
  threadOf: (key: string) => ThreadView | null,
): QuestionRow[] {
  return conversations.filter(isQuestion).map(conversation => {
    const { subject } = conversation

    return {
      id: conversation.id,
      question: conversation.turns[0]?.question ?? '',
      about: subjectLabel(subject, subject.kind === 'thread' ? threadOf(subject.threadKey) : null),
      unread: isUnread(conversation),
      at: lastActivity(conversation),
    }
  })
}
