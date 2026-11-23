import { describe, expect, it } from 'vitest'
import type { PullRequest } from '../domain/types'
import { prEnv } from './env'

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
      CODECOMMS_PR_NUMBER: '1234',
      CODECOMMS_PR_URL: 'https://github.com/acme/web/pull/1234',
      CODECOMMS_BRANCH: 'feat/x',
      CODECOMMS_BASE_BRANCH: 'main',
      CODECOMMS_HEAD_SHA: 'abc123',
      CODECOMMS_REPO: 'acme/web',
    })
  })

  it('passes other people\'s text along exactly as it is', () => {
    expect(prEnv({ ...pr, headRef: '$(touch pwned)' }).CODECOMMS_BRANCH).toBe('$(touch pwned)')
  })
})
