import { classifyAttachment } from '@core/compose/attachments'

export interface ViewableImage {
  src: string
  alt: string
}

/**
 * The image a click landed on, if it should open in the viewer. GitHub links each
 * image to itself, so that link is the image's own. One linking elsewhere, like a
 * CI badge, keeps its link.
 */
export function imageToView(target: Element): ViewableImage | null {
  const img = target.closest('img')
  if (!img?.src || img.closest('g-emoji')) return null
  const link = img.closest<HTMLAnchorElement>('a[href]')
  if (link && link.href !== img.src) return null
  return { src: img.src, alt: img.alt }
}

function isVideoLink(link: HTMLAnchorElement): boolean {
  try {
    const url = new URL(link.href)
    return url.protocol === 'https:' && classifyAttachment(url.pathname, '')?.kind === 'video'
  } catch {
    return false
  }
}

/**
 * Gives each link to a video file an inline player, like the ones GitHub renders
 * for uploads. A bare link hides behind the player, and one with its own text stays.
 * Some links only look like files: Graphite's `.mp4` links are a page behind its
 * login. A player that can't load goes away again and leaves the link.
 */
export function addVideoPlayers(root: Element) {
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (!isVideoLink(link)) continue
    const video = document.createElement('video')
    video.className = 'video-link'
    video.controls = true
    video.preload = 'metadata'
    video.addEventListener(
      'error',
      () => {
        video.remove()
        link.hidden = false
      },
      { once: true },
    )
    video.src = link.href
    link.hidden = link.textContent.trim() === link.href
    link.after(video)
  }
}

export interface ZoomView {
  scale: number
  x: number
  y: number
}

export const MIN_ZOOM = 1
export const MAX_ZOOM = 10

/**
 * Scales by `factor` while keeping `point` still. The offset and point are both
 * relative to the center of the area the image is centered in.
 */
export function zoomAt(view: ZoomView, factor: number, point: { x: number; y: number }): ZoomView {
  const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.scale * factor))
  if (scale === MIN_ZOOM) return { scale, x: 0, y: 0 }
  const ratio = scale / view.scale
  return {
    scale,
    x: point.x - (point.x - view.x) * ratio,
    y: point.y - (point.y - view.y) * ratio,
  }
}
