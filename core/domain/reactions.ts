import type { ReactionContent } from './types'

/** GitHub's fixed set, in the order it shows them. */
export const REACTIONS: { content: ReactionContent, emoji: string, label: string }[] = [
  { content: 'THUMBS_UP', emoji: '👍', label: 'Thumbs up' },
  { content: 'THUMBS_DOWN', emoji: '👎', label: 'Thumbs down' },
  { content: 'LAUGH', emoji: '😄', label: 'Laugh' },
  { content: 'HOORAY', emoji: '🎉', label: 'Hooray' },
  { content: 'CONFUSED', emoji: '😕', label: 'Confused' },
  { content: 'HEART', emoji: '❤️', label: 'Heart' },
  { content: 'ROCKET', emoji: '🚀', label: 'Rocket' },
  { content: 'EYES', emoji: '👀', label: 'Eyes' },
]

/** Who reacted, for a reaction with `count` people behind it and only some of them known. */
export function reactorsLabel(logins: string[], count: number): string | null {
  if (!logins.length) return null
  const names = logins.map(login => `@${login}`)
  const more = count - names.length
  if (more > 0) return `${names.join(', ')} and ${more} more`
  if (names.length === 1) return names[0]!
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
