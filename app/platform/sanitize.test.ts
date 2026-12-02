// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { rememberUpload, renderLocally } from '~/lib/localMarkdown'
import { sanitizeHtml } from './sanitize'

describe('sanitizeHtml', () => {
  it.each([
    ['<img src=x onerror="alert(1)">', 'onerror'],
    ['<script>window.__TAURI_INTERNALS__.invoke("x")</script>', 'script'],
    ['<a href="javascript:alert(1)">x</a>', 'javascript:'],
    ['<iframe src="https://evil.example"></iframe>', 'iframe'],
    ['<svg onload="alert(1)"></svg>', 'onload'],
    ['<form action="https://evil.example"><button>x</button></form>', 'form'],
    ['<base href="https://evil.example/">', 'base'],
    ['<p style="position:fixed;inset:0">x</p>', 'style'],
    ['<meta http-equiv="refresh" content="0;url=https://evil.example">', 'meta'],
    ['<img src="x" srcset="https://evil.example/a.png 1x">', 'srcset'],
  ])('removes the dangerous part of %s', (html, forbidden) => {
    expect(sanitizeHtml(html)).not.toContain(forbidden)
  })

  it.each([
    ['<p>hi <strong>there</strong></p>'],
    ['<a href="https://github.com/o/r/pull/1" class="issue-link">#1</a>'],
    ['<img src="https://camo.githubusercontent.com/a.png" alt="x">'],
    ['<details><summary>more</summary><p>x</p></details>'],
    ['<table><thead><tr><th>a</th></tr></thead></table>'],
    ['<pre><code class="language-ts">const a = 1</code></pre>'],
    ['<g-emoji alias="tada">🎉</g-emoji>'],
    ['<input type="checkbox" disabled="">'],
  ])('keeps what GitHub renders: %s', html => {
    expect(sanitizeHtml(html)).toBe(html)
  })

  it('keeps an uploaded image a stand-in shows from its file', () => {
    rememberUpload('https://github.com/user-attachments/assets/1', {
      name: 'a.png',
      contentType: 'image/png',
      bytes: new Uint8Array([1, 2, 3]),
    })

    expect(sanitizeHtml(renderLocally('![a](https://github.com/user-attachments/assets/1)'))).toContain(
      'src="data:image/png;base64,AQID"',
    )
  })
})
