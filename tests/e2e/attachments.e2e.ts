import { beforeAll, describe, expect, it } from 'vitest'
import { GitHubAdapter } from '../../adapters/github/adapter'
import { createNodeTransport } from '../../adapters/github/nodeTransport'
import { attachmentMarkdown, classifyAttachment } from '../../core/compose/attachments'
import { HostError } from '../../core/sync/interfaces'
import { assertSandbox, SANDBOX } from './guard'

const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg=='),
  c => c.charCodeAt(0),
)
const ASSET = /^https:\/\/github\.com\/user-attachments\/assets\/[\w-]+$/

/** Uploads can't be deleted, so these stay small and only go to the sandbox. */
describe('attachments', () => {
  let adapter: GitHubAdapter

  const upload = (name: string, type: string, bytes = PNG) => {
    const info = classifyAttachment(name, type)
    if (!info) throw new Error(`${name} isn't attachable`)
    return adapter.uploadAttachment(SANDBOX, { name: info.name, contentType: info.contentType, bytes })
  }

  beforeAll(async () => {
    assertSandbox(SANDBOX)
    adapter = new GitHubAdapter(await createNodeTransport())
  })

  it('uploads an image', async () => {
    expect(await upload('e2e.png', 'image/png')).toMatch(ASSET)
  })

  it('handles a name that needs encoding, or a different case of extension', async () => {
    expect(await upload('e2e shöt (1)+&=.png', 'image/png')).toMatch(ASSET)
    expect(await upload('E2E.PNG', 'image/png')).toMatch(ASSET)
  })

  it('takes every type the app offers to upload', async () => {
    // The server goes by the declared type, so the bytes don't have to be the real thing.
    for (const [name, type] of [
      ['e.jpg', 'image/jpeg'],
      ['e.jpeg', 'image/jpeg'],
      ['e.gif', 'image/gif'],
      ['e.webp', 'image/webp'],
      ['e.svg', 'image/svg+xml'],
      ['e.mp4', 'video/mp4'],
      ['e.mov', 'video/quicktime'],
      ['e.webm', 'video/webm'],
    ] as const) {
      expect(await upload(name, type), name).toMatch(ASSET)
    }
  })

  it('gives a readable reason when GitHub refuses a file', async () => {
    const error = await adapter
      .uploadAttachment(SANDBOX, { name: 'e.pdf', contentType: 'application/pdf', bytes: PNG })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(HostError)
    expect((error as HostError).kind).toBe('query')
    expect((error as HostError).message).toContain('allowed content types')
  })

  it('shows up in a posted comment', async () => {
    const url = await upload('e2e-posted.png', 'image/png')
    const page = await adapter.listOpenPulls(SANDBOX, 1, null)
    if (page.kind !== 'page') throw new Error('expected a page')
    const pr = page.pulls.find(p => p.headRef === 'seed/plain')!

    const marker = `e2e attachment ${Date.now()}`
    await adapter.addComment(pr.nodeId, `${marker}\n\n${attachmentMarkdown('image', 'e2e-posted.png', url)}`)

    const [snapshot] = await adapter.fetchPulls(SANDBOX, [pr.nodeId])
    const event = snapshot!.events.find(e => e.body?.includes(marker))!
    expect(event.body).toContain(url)
    expect(event.bodyHtml).toMatch(/<img[^>]+src="https:/)
  })

  it('previews an image and a video before they’re posted', async () => {
    const image = await upload('e2e-preview.png', 'image/png')
    const video = await upload('e2e-preview.mp4', 'video/mp4')
    const html = await adapter.renderMarkdown(
      SANDBOX,
      `${attachmentMarkdown('image', 'a.png', image)}\n\n${attachmentMarkdown('video', 'a.mp4', video)}`,
    )
    expect(html).toMatch(/<img[^>]+src="https:/)
    expect(html).toMatch(/<video[^>]+src="https:/)
  })
})
