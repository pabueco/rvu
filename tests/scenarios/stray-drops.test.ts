import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { refuseStrayDrop } from '~/lib/strayDrops'

const PAGE = `
  <p id="text">Some text</p>
  <input id="field">
  <input id="read-only-field" readonly>
  <textarea id="textarea"></textarea>
  <div id="diff"></div>
`

const element = (id: string) => document.getElementById(id)!

/** Whether the webview is kept from doing its own thing with the drag. */
function isRefused(target: Element, type: string) {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

beforeEach(() => {
  document.body.innerHTML = PAGE
  window.addEventListener('dragover', refuseStrayDrop)
  window.addEventListener('drop', refuseStrayDrop)
})

afterEach(() => {
  window.removeEventListener('dragover', refuseStrayDrop)
  window.removeEventListener('drop', refuseStrayDrop)
  document.body.innerHTML = ''
})

describe.each(['dragover', 'drop'])('a stray %s', type => {
  it('is refused where nothing takes it', () => {
    expect(isRefused(element('text'), type)).toBe(true)
    expect(isRefused(element('read-only-field'), type)).toBe(true)
  })

  it('is left to text fields', () => {
    expect(isRefused(element('field'), type)).toBe(false)
    expect(isRefused(element('textarea'), type)).toBe(false)
  })

  it('is left to a text field inside a diff', () => {
    const shadow = element('diff').attachShadow({ mode: 'open' })
    shadow.innerHTML = '<input>'
    expect(isRefused(shadow.querySelector('input')!, type)).toBe(false)
  })
})
