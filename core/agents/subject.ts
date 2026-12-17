import { lineSpan, pathWithLines } from '../domain/codeLocation'
import type { ThreadView } from '../domain/threadView'
import type { ThreadRecord } from '../domain/types'
import type { QuestionSubject } from './conversation'

const fileName = (path: string) => path.split('/').pop() ?? path

/**
 * 'plans.ts:12', the file's name and the first line; null for a thread not on code. A finding's is
 * findingPlace's, and a part and an item have their titles instead.
 */
export function subjectPlace(subject: QuestionSubject, thread: ThreadRecord | null): string | null {
  if (subject.kind === 'finding' || subject.kind === 'part' || subject.kind === 'item') return null

  if (subject.kind === 'lines') {
    const { path, place } = subject.anchor
    const first = place.subject === 'lines' ? place.start : null

    return pathWithLines(fileName(path), first === null ? null : { start: first, end: first })
  }

  if (thread?.kind !== 'code' || !thread.path) return null
  const span = lineSpan(thread.lineRange)

  return pathWithLines(fileName(thread.path), span && { start: span.start, end: span.start })
}

/** "coderabbit's thread · plans.ts:12", "lines stream.ts:2", "part: Moves the CSV helpers". */
export function subjectLabel(subject: QuestionSubject, thread: ThreadView | null): string {
  if (subject.kind === 'finding') return 'a finding'
  if (subject.kind === 'item') return `item ${subject.itemKey}`
  if (subject.kind === 'part') return `part: ${subject.title}`
  if (subject.kind === 'lines') return `lines ${subjectPlace(subject, null)}`

  const author = thread?.messages[0]?.actor?.login
  const name = author ? `${author}'s thread` : 'a thread'
  const place = subjectPlace(subject, thread?.thread ?? null)

  return place ? `${name} · ${place}` : name
}
