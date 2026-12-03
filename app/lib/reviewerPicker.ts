/**
 * Each lower-case login as it's spelt: as it was asked, else as the user list has it.
 * The reviewer picker goes by lower case, since logins ignore it, but what it sends and
 * what the app then shows should keep the case people see elsewhere.
 */
export function spellLogins(lowered: string[], asked: string[], users: string[]): string[] {
  const spelt = new Map([...users, ...asked].map(login => [login.toLowerCase(), login]))
  return lowered.map(login => spelt.get(login) ?? login)
}
