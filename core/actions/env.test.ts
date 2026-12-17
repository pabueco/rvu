import { describe, expect, it } from 'vitest'
import type { PullRequest } from '../domain/types'
import { BACKGROUND_ENV, fillVariables, prEnv, usesVariable } from './env'

const pr = {
  key: 'acme/web#1234',
  repo: 'acme/web',
  number: 1234,
  url: 'https://github.com/acme/web/pull/1234',
  headRef: 'feat/x',
  baseRef: 'main',
  baseOid: 'base',
  headOid: 'abc123',
} as PullRequest

describe('prEnv', () => {
  it('describes the PR', () => {
    expect(prEnv(pr)).toEqual({
      RVU_PR_NUMBER: '1234',
      RVU_PR_URL: 'https://github.com/acme/web/pull/1234',
      RVU_BRANCH: 'feat/x',
      RVU_BASE_BRANCH: 'main',
      RVU_HEAD_SHA: 'abc123',
      RVU_REPO: 'acme/web',
    })
  })

  it("passes other people's text along exactly as it is", () => {
    expect(prEnv({ ...pr, headRef: '$(touch pwned)' }).RVU_BRANCH).toBe('$(touch pwned)')
  })
})

describe('BACKGROUND_ENV', () => {
  // Nobody presses q in a background run, so a pager would wait forever.
  it('turns pagers off', () => {
    expect(BACKGROUND_ENV).toMatchObject({ GIT_PAGER: 'cat', GH_PAGER: 'cat', PAGER: 'cat' })
  })
})

describe('usesVariable', () => {
  it('finds the plain and the braced form, and not a longer name', () => {
    expect(usesVariable('fix "$RVU_ITEMS"', 'RVU_ITEMS')).toBe(true)
    expect(usesVariable('fix "${RVU_ITEMS}"', 'RVU_ITEMS')).toBe(true)
    expect(usesVariable('echo $RVU_ITEMS_COUNT', 'RVU_ITEMS')).toBe(false)
    expect(usesVariable('echo RVU_ITEMS', 'RVU_ITEMS')).toBe(false)
  })
})

describe('fillVariables', () => {
  it('fills in the plain and the braced form, and leaves other variables alone', () => {
    const values = { RVU_SESSION_ID: 'id-1' }

    expect(fillVariables('x "$RVU_SESSION_ID" ${RVU_SESSION_ID} $RVU_SESSION_IDS $HOME', values)).toBe(
      'x "id-1" id-1 $RVU_SESSION_IDS $HOME',
    )
  })

  it('puts a value in as it is, whatever it looks like', () => {
    expect(fillVariables('$A $B', { A: '$B $&', B: 'b' })).toBe('$B $& b')
  })
})
