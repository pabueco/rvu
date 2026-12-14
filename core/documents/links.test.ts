import { describe, expect, it } from 'vitest'
import { documentLink, localPath } from './links'

describe('documentLink', () => {
  it('leaves links the app opens in the browser to its link handler', () => {
    expect(documentLink('https://x.y', '/d/plan.md')).toEqual({ kind: 'web' })
    expect(documentLink('http://x.y/a?b#c', '/d/plan.md')).toEqual({ kind: 'web' })
    expect(documentLink('vscode://file/a', '/d/plan.md')).toEqual({ kind: 'web' })
  })

  it('points a fragment at the prefixed heading id', () => {
    expect(documentLink('#steps', '/d/plan.md')).toEqual({ kind: 'anchor', id: 'doc-steps' })
    expect(documentLink('#two%20words', '/d/plan.md')).toEqual({ kind: 'anchor', id: 'doc-two words' })
  })

  it('opens markdown files as documents, dropping the fragment', () => {
    expect(documentLink('./other.md#a', '/d/plan.md')).toEqual({ kind: 'document', path: '/d/other.md' })
    expect(documentLink('../notes/x.markdown', '/d/plan.md')).toEqual({ kind: 'document', path: '/notes/x.markdown' })
  })

  it('shows other files in the file manager', () => {
    expect(documentLink('./diagram.pdf', '/d/plan.md')).toEqual({ kind: 'local', path: '/d/diagram.pdf' })
    expect(documentLink('my%20file.txt', '/d/plan.md')).toEqual({ kind: 'local', path: '/d/my file.txt' })
  })

  it('ignores every other scheme', () => {
    expect(documentLink('javascript:alert(1)', '/d/plan.md')).toEqual({ kind: 'none' })
    expect(documentLink('data:text/html,hi', '/d/plan.md')).toEqual({ kind: 'none' })
    expect(documentLink('file:///etc/passwd', '/d/plan.md')).toEqual({ kind: 'none' })
    expect(documentLink('mailto:a@b.c', '/d/plan.md')).toEqual({ kind: 'none' })
    expect(documentLink('//host/x.md', '/d/plan.md')).toEqual({ kind: 'none' })
  })
})

describe('localPath', () => {
  it('is null for sources that are not paths', () => {
    expect(localPath('https://x.y/a.png', '/d/plan.md')).toBeNull()
  })

  it('cuts the query and fragment and keeps a malformed escape as written', () => {
    expect(localPath('a%zz.png?x=1#y', '/d/plan.md')).toBe('/d/a%zz.png')
  })
})
