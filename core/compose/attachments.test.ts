import { describe, expect, it } from 'vitest'
import {
  attachmentMarkdown,
  attachmentSizeError,
  blockAt,
  classifyAttachment,
  commentImageNames,
  hasUploadPlaceholder,
  localImageMarkdown,
  placeholderEdit,
  replacePlaceholder,
  uploadPlaceholder,
  withoutUploadPlaceholders,
} from './attachments'

describe('classifyAttachment', () => {
  it('takes what GitHub takes', () => {
    expect(classifyAttachment('a.png', 'image/png')).toEqual({ kind: 'image', contentType: 'image/png', name: 'a.png' })
    expect(classifyAttachment('a.mov', 'video/quicktime')).toEqual({
      kind: 'video',
      contentType: 'video/quicktime',
      name: 'a.mov',
    })
    expect(classifyAttachment('a.svg', 'image/svg+xml')?.kind).toBe('image')
  })

  it('refuses everything else', () => {
    expect(classifyAttachment('a.pdf', 'application/pdf')).toBeNull()
    expect(classifyAttachment('a.tiff', 'image/tiff')).toBeNull()
    expect(classifyAttachment('notes', '')).toBeNull()
  })

  it('goes by the extension when the browser doesn’t know the type', () => {
    expect(classifyAttachment('a.webm', '')?.contentType).toBe('video/webm')
    expect(classifyAttachment('a.jpeg', 'application/octet-stream')?.contentType).toBe('image/jpeg')
  })

  it('trusts a known type over the extension, and fixes the name to match', () => {
    expect(classifyAttachment('a.txt', 'image/png')?.name).toBe('a.png')
    expect(classifyAttachment('a.png', 'image/jpeg')?.name).toBe('a.jpg')
    expect(classifyAttachment('screenshot', 'image/png')?.name).toBe('screenshot.png')
    expect(classifyAttachment('', 'image/png')?.name).toBe('attachment.png')
  })

  it('keeps an extension that already fits, lowercased', () => {
    expect(classifyAttachment('A.JPEG', 'image/jpeg')?.name).toBe('A.jpeg')
    expect(classifyAttachment('v1.2 shot.PNG', 'image/png')?.name).toBe('v1.2 shot.png')
  })

  it('ignores parameters on the type', () => {
    expect(classifyAttachment('a.mp4', 'video/mp4; codecs="avc1"')?.contentType).toBe('video/mp4')
  })
})

describe('attachmentSizeError', () => {
  const MB = 1024 * 1024

  it('allows up to the limit of each kind', () => {
    expect(attachmentSizeError('a', 'image', 10 * MB)).toBeNull()
    expect(attachmentSizeError('a', 'video', 100 * MB)).toBeNull()
  })

  it('names the file and the limit', () => {
    expect(attachmentSizeError('a.png', 'image', 10 * MB + 1)).toBe('a.png is too large. Images can be up to 10 MB.')
    expect(attachmentSizeError('a.mp4', 'video', 100 * MB + 1)).toBe('a.mp4 is too large. Videos can be up to 100 MB.')
  })

  it('refuses an empty file', () => {
    expect(attachmentSizeError('a.png', 'image', 0)).toBe('a.png is empty.')
  })
})

describe('attachmentMarkdown', () => {
  it('embeds an image, and leaves a video as a bare URL so it plays', () => {
    expect(attachmentMarkdown('image', 'a.png', 'https://x/1')).toBe('![a.png](https://x/1)')
    expect(attachmentMarkdown('video', 'a.mp4', 'https://x/1')).toBe('https://x/1')
  })

  it('can’t be broken out of by a file name', () => {
    expect(attachmentMarkdown('image', 'a]b[c\\.png', 'https://x/1')).toBe('![a\\]b\\[c\\\\.png](https://x/1)')
    expect(attachmentMarkdown('image', 'a\nb.png', 'https://x/1')).toBe('![a b.png](https://x/1)')
  })
})

describe('images on disk', () => {
  const folder = '/Users/you/Library/Application Support/rvu/documents'

  it('are linked whole, with the space in rvu’s data folder', () => {
    expect(localImageMarkdown('shot.png', `${folder}/d1/a.png`)).toBe(
      '![shot.png](</Users/you/Library/Application Support/rvu/documents/d1/a.png>)',
    )
  })

  it('are found again in a comment, only those of its document', () => {
    const body = [
      localImageMarkdown('we]ird.png', `${folder}/d1/a.png`),
      'In between.',
      localImageMarkdown('other.png', `${folder}/d2/b.png`),
      localImageMarkdown('two.png', `${folder}/d1/c.png`),
    ].join('\n')

    expect(commentImageNames(body, 'd1')).toEqual(['a.png', 'c.png'])
  })
})

describe('upload placeholders', () => {
  const placeholder = uploadPlaceholder('a.png', 'id-1')

  it('are found anywhere in a body', () => {
    expect(hasUploadPlaceholder(`before\n\n${placeholder}\n\nafter`)).toBe(true)
    expect(hasUploadPlaceholder(uploadPlaceholder('we]ird[.png', 'id-2'))).toBe(true)
  })

  it('aren’t confused with ordinary images, and give the same answer every time', () => {
    expect(hasUploadPlaceholder('![Uploading a.png…](https://x/1)')).toBe(false)
    expect(hasUploadPlaceholder(placeholder)).toBe(true)
    expect(hasUploadPlaceholder(placeholder)).toBe(true)
  })

  it('can be taken out of text that leaves the app', () => {
    expect(withoutUploadPlaceholders(`one\n\n${placeholder}\n\ntwo`)).toBe('one\n\ntwo')
  })
})

describe('blockAt', () => {
  it('needs no line breaks in an empty document', () => {
    expect(blockAt('', '', 'X')).toEqual({ insert: 'X', end: 1 })
  })

  it('sets the text apart from what’s around it', () => {
    expect(blockAt('a', 'b', 'X')).toEqual({ insert: '\n\nX\n\n', end: 3 })
  })

  it('reuses line breaks that are already there', () => {
    expect(blockAt('a\n', '\nb', 'X')).toEqual({ insert: '\nX\n', end: 2 })
    expect(blockAt('a\n\n', '\n\nb', 'X')).toEqual({ insert: 'X', end: 1 })
  })
})

describe('placeholderEdit', () => {
  const apply = (body: string, insert: string) => {
    const edit = placeholderEdit(body, 'P', insert)!
    return body.slice(0, edit.from) + edit.insert + body.slice(edit.to)
  }

  it('swaps in the result', () => {
    expect(apply('a\n\nP\n\nb', 'URL')).toBe('a\n\nURL\n\nb')
  })

  it('takes the blank lines along when there’s no result', () => {
    expect(apply('a\n\nP\n\nb', '')).toBe('a\n\nb')
    expect(apply('P\n\nb', '')).toBe('b')
    expect(apply('a\n\nP', '')).toBe('a')
    expect(apply('P', '')).toBe('')
  })

  it('gives nothing when the placeholder is gone, which cancels the insert', () => {
    expect(placeholderEdit('a', 'P', 'URL')).toBeNull()
  })
})

describe('replacePlaceholder', () => {
  it('gives the text with the result in it, or null when the placeholder is gone', () => {
    expect(replacePlaceholder('a\n\nP\n\nb', 'P', 'URL')).toBe('a\n\nURL\n\nb')
    expect(replacePlaceholder('a', 'P', 'URL')).toBeNull()
  })
})
