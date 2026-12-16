// What jsdom lacks, for the scenarios that mount components.
import { onTestFinished, vi } from 'vitest'

/** jsdom lays nothing out, so sizes never change and nothing scrolls. */
export function stubLayout() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Element.prototype.scrollIntoView = () => {}

  onTestFinished(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  })
}
