// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addVideoPlayers,
  imageToView,
  freeLocalImages,
  loadLocalImages,
  MAX_ZOOM,
  zoomAt,
  type LocalImage,
} from './media'
import { documentImage } from './tauri'

vi.mock('./tauri', () => ({ documentImage: vi.fn(async () => new Uint8Array([1, 2])) }))

function render(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  return root
}

const IMG = 'https://private-user-images.githubusercontent.com/1/a.png?jwt=x'

describe('imageToView', () => {
  it('opens an image on its own', () => {
    const root = render(`<p><img src="${IMG}" alt="shot"></p>`)
    expect(imageToView(root.querySelector('img')!)).toEqual({ src: IMG, alt: 'shot' })
  })

  it('opens an image that links to itself, as GitHub renders them', () => {
    const root = render(`<a href="${IMG}"><img src="${IMG}" alt=""></a>`)
    expect(imageToView(root.querySelector('img')!)).toEqual({ src: IMG, alt: '' })
  })

  it('leaves an image that links elsewhere to its link', () => {
    const root = render(`<a href="https://ci.example.com"><img src="https://ci.example.com/badge.svg"></a>`)
    expect(imageToView(root.querySelector('img')!)).toBeNull()
  })

  it('leaves emoji alone', () => {
    const root = render(`<g-emoji><img src="https://github.githubassets.com/e.png"></g-emoji>`)
    expect(imageToView(root.querySelector('img')!)).toBeNull()
  })

  it('ignores clicks that aren’t on an image', () => {
    expect(imageToView(render('<p>text</p>').querySelector('p')!)).toBeNull()
  })
})

describe('addVideoPlayers', () => {
  it('shows a player in place of a bare video link', () => {
    const url = 'https://example.com/clip.mp4'
    const root = render(`<p><a href="${url}">${url}</a></p>`)
    addVideoPlayers(root)
    expect(root.querySelector('a')!.hidden).toBe(true)
    const video = root.querySelector('video')!
    expect(video.src).toBe(url)
    expect(video.controls).toBe(true)
  })

  it('brings the link back when the player can’t load it', () => {
    const url = 'https://app.graphite.com/user-attachments/video/abc.mp4'
    const root = render(`<p><a href="${url}">${url}</a></p>`)
    addVideoPlayers(root)
    root.querySelector('video')!.dispatchEvent(new Event('error'))
    expect(root.querySelector('video')).toBeNull()
    expect(root.querySelector('a')!.hidden).toBe(false)
  })

  it('keeps a labelled link and adds the player after it', () => {
    const root = render(`<p><a href="https://example.com/demo.MOV">the demo</a></p>`)
    addVideoPlayers(root)
    const link = root.querySelector('a')!
    expect(link.hidden).toBe(false)
    expect(link.nextElementSibling?.tagName).toBe('VIDEO')
  })

  it('recognizes a signed URL by its path', () => {
    const url = 'https://private-user-images.githubusercontent.com/1/clip.webm?jwt=abc.def'
    const root = render(`<a href="${url}">${url}</a>`)
    addVideoPlayers(root)
    expect(root.querySelector('video')?.src).toBe(url)
  })

  it('leaves other links alone', () => {
    const root = render(
      `<a href="https://example.com/notes.txt">notes</a><a href="http://example.com/clip.mp4">clip</a>`,
    )
    addVideoPlayers(root)
    expect(root.querySelector('video')).toBeNull()
    expect(root.querySelectorAll('a')).toHaveLength(2)
  })
})

describe('loadLocalImages', () => {
  const blobs: Blob[] = []
  const createObjectURL = vi.fn((blob: Blob) => `blob:${blobs.push(blob)}`)
  const revokeObjectURL = vi.fn()

  beforeEach(() => {
    blobs.length = 0
    createObjectURL.mockClear()
    // jsdom has no blob URLs.
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = revokeObjectURL
  })

  const loaded = () => new Promise(resolve => setTimeout(resolve))

  it('shows a local image from its bytes', async () => {
    const root = render('<img data-local-src="/docs/a.png" alt="a">')
    document.body.append(root)

    loadLocalImages(root, new Map())
    await loaded()

    expect(documentImage).toHaveBeenCalledWith('/docs/a.png')
    expect(root.querySelector('img')!.getAttribute('src')).toBe('blob:1')
  })

  it('gives an SVG its type, which the webview needs to draw it', async () => {
    const root = render('<img data-local-src="/docs/a.svg">')
    document.body.append(root)

    loadLocalImages(root, new Map())
    await loaded()

    expect(blobs[0]!.type).toBe('image/svg+xml')
  })

  it('frees the images it loaded', async () => {
    const root = render('<img data-local-src="/docs/a.png">')
    document.body.append(root)

    const images = new Map<string, LocalImage>()
    loadLocalImages(root, images)
    await loaded()
    freeLocalImages(images)

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:1')
  })

  it('shows an image it has again at once, and keeps it while the file is the same', async () => {
    const images = new Map<string, LocalImage>()
    const root = render('<img data-local-src="/docs/a.png">')
    document.body.append(root)
    loadLocalImages(root, images)
    await loaded()

    root.innerHTML = '<img data-local-src="/docs/a.png">'
    loadLocalImages(root, images)
    expect(root.querySelector('img')!.getAttribute('src')).toBe('blob:1')
    await loaded()

    expect(root.querySelector('img')!.getAttribute('src')).toBe('blob:1')
    expect(createObjectURL).toHaveBeenCalledTimes(1)
  })

  it('swaps an image whose file changed', async () => {
    const images = new Map<string, LocalImage>()
    const root = render('<img data-local-src="/docs/a.png">')
    document.body.append(root)
    loadLocalImages(root, images)
    await loaded()

    vi.mocked(documentImage).mockResolvedValueOnce(new Uint8Array([9, 9]))
    loadLocalImages(root, images)
    await loaded()

    expect(root.querySelector('img')!.getAttribute('src')).toBe('blob:2')
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:1')
  })

  it('skips an image that was replaced while it loaded', async () => {
    const root = render('<img data-local-src="/docs/a.png">')
    document.body.append(root)

    loadLocalImages(root, new Map())
    root.innerHTML = ''
    await loaded()

    expect(createObjectURL).not.toHaveBeenCalled()
  })
})

describe('zoomAt', () => {
  it('keeps the offset when zooming at the center', () => {
    expect(zoomAt({ scale: 2, x: 10, y: -5 }, 2, { x: 10, y: -5 })).toEqual({ scale: 4, x: 10, y: -5 })
  })

  it('keeps the point under the cursor still', () => {
    const point = { x: 100, y: 50 }
    const before = { scale: 1, x: 0, y: 0 }
    const after = zoomAt(before, 2, point)
    // A point on the image at `point` sits (point - offset) / scale from the image's center.
    expect((point.x - after.x) / after.scale).toBeCloseTo((point.x - before.x) / before.scale)
    expect((point.y - after.y) / after.scale).toBeCloseTo((point.y - before.y) / before.scale)
  })

  it('clamps the scale, and recenters at the fit size', () => {
    expect(zoomAt({ scale: 8, x: 0, y: 0 }, 4, { x: 0, y: 0 }).scale).toBe(MAX_ZOOM)
    expect(zoomAt({ scale: 2, x: 40, y: 40 }, 0.1, { x: 5, y: 5 })).toEqual({ scale: 1, x: 0, y: 0 })
  })
})
