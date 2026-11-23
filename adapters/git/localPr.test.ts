import { describe, expect, it } from 'vitest'
import { parseGitDiff, parseLocalPr, remoteFor } from './localPr'

// Real output of `git diff --raw --no-abbrev -p -M` over an added, a removed, a binary, two
// renamed, a modified file with spaces and one whose name git quotes.
const DIFF =
  ':000000 100644 0000000000000000000000000000000000000000 d5f7fc3f74f7dec08280f370a975b112e8f60818 A\tadded.txt\n:100644 000000 b023018cabc396e7692c70bbf5784a93d3f738ab 0000000000000000000000000000000000000000 D\tgone.txt\n:100644 100644 88768efdf77ec78c9a995f94881793be6a41752b f68ed8037341be54a4bad1485a8deb1be7188467 M\timg.bin\n:100644 100644 4cb29ea38f70d7c61b2a3a25b02e3bdf44905402 6addb9b7c753aa12cdc6c0f22d7c7fe4b43ec8eb R052\tkeep.txt\tkept.txt\n:100644 100644 e14c9adfcbb812074afba833df71356c25482ab5 5edd187800c551983ff51e655d3098a1e3dae6fa R054\told.txt\tnew.txt\n:000000 100644 0000000000000000000000000000000000000000 117827fae72c43648dddd838528be84d144eb5e3 A\tnoeol.txt\n:000000 100644 0000000000000000000000000000000000000000 bca70f35318f31dd1d1d1d2d2e64c19b880899ff A\t"quo\\"te.txt"\n:100644 100644 587be6b4c3f93f93c489c0111bba5596147a26cb 975fbec8256d3e8a3797e7a3611380f27c49f4ac M\tsp ace ü.txt\n\ndiff --git a/added.txt b/added.txt\nnew file mode 100644\nindex 0000000..d5f7fc3\n--- /dev/null\n+++ b/added.txt\n@@ -0,0 +1 @@\n+added\ndiff --git a/gone.txt b/gone.txt\ndeleted file mode 100644\nindex b023018..0000000\n--- a/gone.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-bye\ndiff --git a/img.bin b/img.bin\nindex 88768ef..f68ed80 100644\nBinary files a/img.bin and b/img.bin differ\ndiff --git a/keep.txt b/kept.txt\nsimilarity index 52%\nrename from keep.txt\nrename to kept.txt\nindex 4cb29ea..6addb9b 100644\n--- a/keep.txt\n+++ b/kept.txt\n@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n three\n+four\ndiff --git a/old.txt b/new.txt\nsimilarity index 54%\nrename from old.txt\nrename to new.txt\nindex e14c9ad..5edd187 100644\n--- a/old.txt\n+++ b/new.txt\n@@ -1,2 +1,2 @@\n old name content\n-line2\n+line2 changed\ndiff --git a/noeol.txt b/noeol.txt\nnew file mode 100644\nindex 0000000..117827f\n--- /dev/null\n+++ b/noeol.txt\n@@ -0,0 +1 @@\n+noeol\n\\ No newline at end of file\ndiff --git "a/quo\\"te.txt" "b/quo\\"te.txt"\nnew file mode 100644\nindex 0000000..bca70f3\n--- /dev/null\n+++ "b/quo\\"te.txt"\n@@ -0,0 +1 @@\n+q\ndiff --git a/sp ace ü.txt b/sp ace ü.txt\nindex 587be6b..975fbec 100644\n--- a/sp ace ü.txt\t\n+++ b/sp ace ü.txt\t\n@@ -1 +1 @@\n-x\n+y\n'

describe('parseGitDiff', () => {
  const files = parseGitDiff(DIFF)
  const byPath = new Map(files.map(f => [f.path, f]))

  it("lists every file, in git's order", () => {
    expect(files.map(f => f.path)).toEqual([
      'added.txt',
      'gone.txt',
      'img.bin',
      'kept.txt',
      'new.txt',
      'noeol.txt',
      'quo"te.txt',
      'sp ace ü.txt',
    ])
  })

  it('reads status, blob and the previous path', () => {
    expect(byPath.get('added.txt')).toMatchObject({
      status: 'added',
      blobSha: 'd5f7fc3f74f7dec08280f370a975b112e8f60818',
      previousPath: null,
    })
    expect(byPath.get('gone.txt')).toMatchObject({ status: 'removed', blobSha: null, deletions: 1, additions: 0 })
    expect(byPath.get('new.txt')).toMatchObject({
      status: 'renamed',
      previousPath: 'old.txt',
      additions: 1,
      deletions: 1,
    })
    expect(byPath.get('sp ace ü.txt')).toMatchObject({
      status: 'modified',
      blobSha: '975fbec8256d3e8a3797e7a3611380f27c49f4ac',
    })
  })

  it('keeps only the hunks as the patch, as GitHub sends them', () => {
    expect(byPath.get('kept.txt')?.patch).toBe('@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n three\n+four')
    expect(byPath.get('kept.txt')).toMatchObject({ additions: 2, deletions: 1 })
    expect(byPath.get('noeol.txt')?.patch).toBe('@@ -0,0 +1 @@\n+noeol\n\\ No newline at end of file')
  })

  it('has no patch for a binary file', () => {
    expect(byPath.get('img.bin')).toMatchObject({
      patch: null,
      additions: 0,
      deletions: 0,
      blobSha: 'f68ed8037341be54a4bad1485a8deb1be7188467',
    })
  })

  it('reads an empty diff as no files', () => {
    expect(parseGitDiff('')).toEqual([])
  })

  it('keeps a pure rename, which has no hunks', () => {
    const raw =
      ':100644 100644 aaaa aaaa R100\told.ts\tnew.ts\n\ndiff --git a/old.ts b/new.ts\nsimilarity index 100%\nrename from old.ts\nrename to new.ts\n'
    expect(parseGitDiff(raw)).toEqual([
      {
        path: 'new.ts',
        previousPath: 'old.ts',
        status: 'renamed',
        blobSha: 'aaaa',
        patch: null,
        additions: 0,
        deletions: 0,
      },
    ])
  })
})

describe('parseLocalPr', () => {
  it('reads behind, then ahead', () => {
    expect(parseLocalPr({ tip: 'abc\n', mergeBase: 'def\n', counts: '1\t3\n', remotes: '' })).toEqual({
      tip: 'abc',
      mergeBase: 'def',
      counts: { ahead: 3, behind: 1 },
    })
  })

  it('has no counts without the remote head', () => {
    expect(parseLocalPr({ tip: 'abc', mergeBase: null, counts: null, remotes: '' })).toEqual({
      tip: 'abc',
      mergeBase: null,
      counts: null,
    })
  })
})

describe('remoteFor', () => {
  const remotes = [
    'fork\tgit@github.com:me/name.git (fetch)',
    'origin\tgit@github.com:Owner/name.git (fetch)',
    'origin\tgit@github.com:Owner/name.git (push)',
    'other\thttps://github.com/owner/name-two (fetch)',
  ].join('\n')

  it('finds the remote for the repo, ignoring case', () => {
    expect(remoteFor(remotes, 'owner/name')).toBe('origin')
    expect(remoteFor(remotes, 'owner/name-two')).toBe('other')
  })

  it('finds nothing for another repo', () => {
    expect(remoteFor(remotes, 'owner/nam')).toBeNull()
  })
})
