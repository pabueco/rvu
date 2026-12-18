import type { MentionableUser } from '@core/compose/editing'
import type { Reviewer } from '@core/domain/reviewers'

/**
 * Each lower-case login as it's spelt: as it was asked, else as the user list has it.
 * The reviewer picker goes by lower case, since logins ignore it, but what it sends and
 * what the app then shows should keep the case people see elsewhere.
 */
export function spellLogins(lowered: string[], asked: string[], users: string[]): string[] {
  const spelt = new Map([...users, ...asked].map(login => [login.toLowerCase(), login]))
  return lowered.map(login => spelt.get(login) ?? login)
}

export interface PickerPerson {
  login: string
  name: string | null
  /** What they last said, for someone who reviewed and isn't asked again. */
  review?: Reviewer
}

export interface ReviewerGroups {
  asked: PickerPerson[]
  reviewed: PickerPerson[]
  others: PickerPerson[]
}

/**
 * The picker's people, in three groups: who's asked, who reviewed and isn't asked again,
 * so they're easy to ask once their feedback is addressed, and everyone else. Teams
 * and bots aren't picked here, and pending requests are already among the asked.
 */
export function reviewerGroups({
  users,
  chosen,
  reviewed = [],
  exclude = [],
}: {
  users: MentionableUser[]
  chosen: string[]
  reviewed?: Reviewer[]
  exclude?: string[]
}): ReviewerGroups {
  const lower = (login: string) => login.toLowerCase()
  const excluded = new Set(exclude.map(lower))
  const asked = new Set(chosen.map(lower))
  const namesByLogin = new Map(users.map(u => [lower(u.login), u.name]))
  const isAllowed = (login: string) => !excluded.has(lower(login))

  // Someone asked who isn't mentionable, such as a former member, still shows, so they can be taken off.
  const missing = chosen.filter(login => !namesByLogin.has(lower(login))).map(login => ({ login, name: null }))
  const people = [...missing, ...users].filter(p => isAllowed(p.login))

  const pastReviewers = reviewed
    .filter(r => r.kind === 'user' && r.state !== 'requested' && !asked.has(lower(r.name)) && isAllowed(r.name))
    .map(r => ({ login: r.name, name: namesByLogin.get(lower(r.name)) ?? null, review: r }))
  const hasReviewed = new Set(pastReviewers.map(p => lower(p.login)))

  return {
    asked: people.filter(p => asked.has(lower(p.login))),
    reviewed: pastReviewers,
    others: people.filter(p => !asked.has(lower(p.login)) && !hasReviewed.has(lower(p.login))),
  }
}
