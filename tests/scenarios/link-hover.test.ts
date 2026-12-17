import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useHoveredLink } from '~/components/peek/useHoveredLink'

const PAGE = `
  <div class="markdown-body">
    <p id="text">Some text</p>
    <a id="first" href="https://github.com/o/r/pull/1">first</a>
    <a id="second" href="https://github.com/o/r/pull/2"><code id="inside-second">second</code></a>
    <a id="plain" href="https://example.com">plain</a>
    <div class="Box-header"><a id="unfolded" href="https://github.com/o/r/pull/3">unfolded</a></div>
  </div>
  <a id="outside" href="https://github.com/o/r/pull/4">outside</a>
  <div data-link-peek>
    <div id="popover" class="markdown-body"><a id="in-popover" href="https://github.com/o/r/pull/5">in it</a></div>
  </div>
`

let hover: ReturnType<typeof useHoveredLink>
let host: VueWrapper

const element = (id: string) => document.getElementById(id)!
const pointerOver = (id: string) => element(id).dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
const pressOn = (id: string) => element(id).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
const press = (init: KeyboardEventInit) =>
  element('text').dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }))
const hoveredId = () => hover.hovered.value?.element.id ?? null

/** Rests on a link until it opens. */
function open(id: string) {
  pointerOver(id)
  vi.advanceTimersByTime(300)
}

beforeEach(() => {
  const Host = defineComponent(() => {
    hover = useHoveredLink()
    return () => h('div', { innerHTML: PAGE })
  })
  host = mount(Host, { attachTo: document.body })
})

afterEach(() => host.unmount())

describe('hovering a link in markdown', () => {
  it('opens 300 ms after the pointer rests on a link', () => {
    pointerOver('first')
    vi.advanceTimersByTime(299)
    expect(hover.hovered.value).toBeNull()

    vi.advanceTimersByTime(1)
    expect(hover.hovered.value).toEqual({ element: element('first'), target: { kind: 'pr', repo: 'o/r', number: 1 } })
  })

  it('closes 150 ms after the pointer leaves', () => {
    open('first')
    pointerOver('text')
    vi.advanceTimersByTime(149)
    expect(hoveredId()).toBe('first')

    vi.advanceTimersByTime(1)
    expect(hoveredId()).toBeNull()
  })

  it('stays open on the way into the popover', () => {
    open('first')
    pointerOver('text')
    vi.advanceTimersByTime(100)
    pointerOver('popover')
    vi.advanceTimersByTime(1000)
    expect(hoveredId()).toBe('first')
  })

  it("a link passed on the way into the popover doesn't take over", () => {
    open('first')
    pointerOver('second')
    vi.advanceTimersByTime(100)
    pointerOver('popover')
    vi.advanceTimersByTime(1000)
    expect(hoveredId()).toBe('first')
  })

  it('moves on to another link the pointer rests on', () => {
    open('first')
    pointerOver('second')
    vi.advanceTimersByTime(200)
    // Onto a part of the same link, which isn't a new start.
    pointerOver('inside-second')
    expect(hoveredId()).toBeNull()

    vi.advanceTimersByTime(100)
    expect(hoveredId()).toBe('second')
  })

  it('a click before it opens keeps it closed', () => {
    pointerOver('first')
    vi.advanceTimersByTime(100)
    pressOn('first')
    vi.advanceTimersByTime(1000)
    expect(hoveredId()).toBeNull()
  })

  it.each(['plain', 'outside', 'unfolded', 'in-popover'])('leaves other links alone (%s)', id => {
    open(id)
    vi.advanceTimersByTime(700)
    expect(hoveredId()).toBeNull()
  })

  it("doesn't open for a link that's gone", () => {
    pointerOver('first')
    vi.advanceTimersByTime(100)
    element('first').remove()
    vi.advanceTimersByTime(200)
    expect(hover.hovered.value).toBeNull()
  })

  it('closes when the pointer leaves the window', () => {
    open('first')
    document.documentElement.dispatchEvent(new MouseEvent('pointerleave'))
    vi.advanceTimersByTime(150)
    expect(hoveredId()).toBeNull()
  })

  it('never opens for a link crossed on the way out of the window', () => {
    pointerOver('first')
    document.documentElement.dispatchEvent(new MouseEvent('pointerleave'))
    vi.advanceTimersByTime(1000)
    expect(hoveredId()).toBeNull()
  })

  it('closes on a key, as a shortcut can take the link away', () => {
    open('first')
    press({ key: 'j' })
    expect(hoveredId()).toBeNull()
  })

  it('stays while its text is copied', () => {
    open('first')
    press({ key: 'Meta', metaKey: true })
    press({ key: 'c', metaKey: true })
    expect(hoveredId()).toBe('first')
  })

  it("doesn't open while text is being selected", () => {
    element('first').dispatchEvent(new MouseEvent('pointerover', { bubbles: true, buttons: 1 }))
    vi.advanceTimersByTime(1000)
    expect(hoveredId()).toBeNull()
  })
})
