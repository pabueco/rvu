import type { MentionableUser } from '@core/compose/editing'
import type { Actor, Viewer } from '@core/domain/types'

export const viewer: Viewer = { login: 'sam', teams: ['acme/web'] }

export const sam: Actor = { login: 'sam', kind: 'user' }
export const anna: Actor = { login: 'anna-k', kind: 'user' }
export const jonas: Actor = { login: 'jonas', kind: 'user' }
export const lee: Actor = { login: 'lee-wong', kind: 'user' }
export const linus: Actor = { login: 'linus', kind: 'user' }
export const lucy: Actor = { login: 'lucy', kind: 'user' }
export const ciBot: Actor = { login: 'ci-bot', kind: 'bot' }
export const linearBot: Actor = { login: 'linear-code', kind: 'bot' }
export const coderabbit: Actor = { login: 'coderabbitai', kind: 'bot' }
/** A coding agent pushing fixes to the viewer's PR. */
export const fixAgent: Actor = { login: 'fix-agent', kind: 'bot' }

/** Who can be mentioned or asked to review in the repos. */
export const mentionable: MentionableUser[] = [
  { login: 'sam', name: 'Sam Rivera' },
  { login: 'anna-k', name: 'Anna Kowalski' },
  { login: 'jonas', name: 'Jonas Berg' },
  { login: 'lee-wong', name: 'Lee Wong' },
  { login: 'linus', name: null },
  { login: 'lucy', name: 'Lucy Hart' },
]
