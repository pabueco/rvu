import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { useComposing } from '~/composables/useComposing'

let composing: ReturnType<typeof useComposing>['composing']
let host: VueWrapper

const element = (id: string) => document.getElementById(id)!
const press = (id: string) => element(id).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))

/** The editor loses the focus to another element, or to nothing. */
const focusGoesTo = (next: Element | null) =>
  element('editor').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: next }))

beforeEach(async () => {
  const Host = defineComponent(() => {
    const box = ref<HTMLElement | null>(null)
    const composer = useComposing(box)
    composing = composer.composing

    return () =>
      h('div', { id: 'pane', tabindex: -1 }, [
        h('div', { ref: box, onFocusin: composer.onFocusIn, onFocusout: composer.onFocusOut }, [
          h('textarea', { id: 'editor' }),
          h('button', { id: 'tool' }),
        ]),
        h('button', { id: 'elsewhere' }),
      ])
  })
  host = mount(Host, { attachTo: document.body })

  composing.value = true
  await host.vm.$nextTick()
})

afterEach(() => host.unmount())

describe('using a composer that is one line at rest', () => {
  it('counts as used once the focus is in it, as when its editor already shows for its text', () => {
    composing.value = false
    element('editor').focus()

    expect(composing.value).toBe(true)
  })

  it("stays open when one of its tools is clicked, which in WebKit focuses the pane it's in", () => {
    press('tool')
    focusGoesTo(element('pane'))

    expect(composing.value).toBe(true)
  })

  it('stays open when the focus goes to nothing, as when switching to another app', () => {
    focusGoesTo(null)

    expect(composing.value).toBe(true)
  })

  it('closes on a click elsewhere in the pane', () => {
    press('pane')

    expect(composing.value).toBe(false)
  })

  it('closes when the focus moves to something else', () => {
    focusGoesTo(element('elsewhere'))

    expect(composing.value).toBe(false)
  })
})
