import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { useScrollIntoView } from './useScrollIntoView'

/** An item, and the spy its scrolling into view calls. */
function item() {
  const scrolled = vi.fn()
  return { element: { scrollIntoView: scrolled } as unknown as HTMLElement, scrolled }
}

describe('useScrollIntoView', () => {
  it('scrolls to a highlighted item as it appears', async () => {
    const el = ref<HTMLElement | null>(null)
    useScrollIntoView(el, () => true)

    const { element, scrolled } = item()
    el.value = element
    await nextTick()

    expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' })
  })

  it('only scrolls when the highlight moves to it, with onAppear off', async () => {
    const el = ref<HTMLElement | null>(null)
    const active = ref(true)
    useScrollIntoView(el, () => active.value, { onAppear: false })

    const { element, scrolled } = item()
    el.value = element
    await nextTick()
    expect(scrolled).not.toHaveBeenCalled()

    active.value = false
    await nextTick()
    active.value = true
    await nextTick()
    expect(scrolled).toHaveBeenCalledOnce()
  })
})
