import { describe, expect, it } from 'vitest'
import { actionsForRepo, validateAction, type Action } from './action'

const action = (name: string, repos: string[] | null): Action => ({
  id: name,
  name,
  command: 'true',
  mode: 'background',
  repos,
})

describe('validateAction', () => {
  it('needs a name and a command', () => {
    expect(validateAction({ name: ' ', command: 'pnpm test' })).not.toBeNull()
    expect(validateAction({ name: 'Run tests', command: '  ' })).not.toBeNull()
    expect(validateAction({ name: 'Run tests', command: 'pnpm test' })).toBeNull()
  })
})

describe('actionsForRepo', () => {
  const actions = [action('Sync', ['o/b']), action('Deploy', null), action('Test', ['o/a', 'o/b'])]

  it('keeps actions for every repo and those listing this one, by name', () => {
    expect(actionsForRepo(actions, 'o/a').map(a => a.name)).toEqual(['Deploy', 'Test'])
    expect(actionsForRepo(actions, 'o/b').map(a => a.name)).toEqual(['Deploy', 'Sync', 'Test'])
  })

  it('keeps only the ones for all repos in a repo nothing lists', () => {
    expect(actionsForRepo(actions, 'o/c').map(a => a.name)).toEqual(['Deploy'])
  })
})
