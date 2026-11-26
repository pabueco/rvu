import { describe, expect, it } from 'vitest'
import { parseRepoInput } from './repos'

describe('parseRepoInput', () => {
  it('takes owner/name as it is', () => {
    expect(parseRepoInput('octo/app')).toBe('octo/app')
  })

  it('takes a GitHub URL, with or without www, .git or a trailing slash', () => {
    expect(parseRepoInput('https://github.com/octo/app')).toBe('octo/app')
    expect(parseRepoInput('http://www.github.com/octo/app/')).toBe('octo/app')
    expect(parseRepoInput('https://github.com/octo/app.git')).toBe('octo/app')
  })

  it('ignores surrounding whitespace', () => {
    expect(parseRepoInput('  octo/app \n')).toBe('octo/app')
  })

  it('keeps dots, dashes and underscores in names', () => {
    expect(parseRepoInput('my-org/app.js_v2')).toBe('my-org/app.js_v2')
  })

  it('rejects anything else', () => {
    expect(parseRepoInput('app')).toBeNull()
    expect(parseRepoInput('octo/app/tree/main')).toBeNull()
    expect(parseRepoInput('https://gitlab.com/octo/app')).toBeNull()
    expect(parseRepoInput('')).toBeNull()
  })
})
