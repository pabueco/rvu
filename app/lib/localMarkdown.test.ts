import { describe, expect, it } from 'vitest'
import { rememberUpload, renderLocally } from './localMarkdown'

describe('renderLocally', () => {
  it('renders GitHub-flavored markdown, with line breaks as in comments', () => {
    expect(renderLocally('| a |\n|---|\n| b |')).toContain('<table>')
    expect(renderLocally('- [x] done')).toContain('type="checkbox"')
    expect(renderLocally('~~gone~~')).toContain('<del>')
    expect(renderLocally('```ts\nconst a = 1\n```')).toContain('<code class="language-ts">')
    expect(renderLocally('a\nb')).toContain('<br>')
  })

  it('shows an uploaded image from its file', () => {
    rememberUpload('https://github.com/user-attachments/assets/1', {
      name: 'a.png',
      contentType: 'image/png',
      bytes: new Uint8Array([1, 2, 3]),
    })

    expect(renderLocally('![a](https://github.com/user-attachments/assets/1)')).toContain(
      'src="data:image/png;base64,AQID"',
    )
  })

  it('leaves other images and uploaded videos as they are', () => {
    rememberUpload('https://github.com/user-attachments/assets/2', {
      name: 'v.mp4',
      contentType: 'video/mp4',
      bytes: new Uint8Array([1]),
    })

    expect(renderLocally('![b](https://example.com/b.png)')).toContain('src="https://example.com/b.png"')
    expect(renderLocally('https://github.com/user-attachments/assets/2')).not.toContain('data:')
  })
})
