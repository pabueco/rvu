import type { Actor } from '@core/domain/types'

/** An app's picture is on its bot account, whose login has the suffix that's stored without. */
export function avatarUrl(actor: Actor): string {
  const account = actor.kind === 'bot' ? `${actor.login}[bot]` : actor.login
  return `https://avatars.githubusercontent.com/${encodeURIComponent(account)}?s=48`
}
