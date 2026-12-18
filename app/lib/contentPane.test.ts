// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { enterContentPane, inContentPane, keepContentFocus, leaveContentPane } from './contentPane'

const element = (id: string) => document.getElementById(id)!

beforeEach(() => {
  document.body.innerHTML = `
    <button id="outside"></button>
    <div id="pane" tabindex="-1" data-arrow-scroll><button id="inside"></button></div>
    <div id="second" tabindex="-1" data-arrow-scroll></div>
  `
})

describe('enterContentPane', () => {
  it('focuses the first pane', () => {
    enterContentPane()
    expect(document.activeElement).toBe(element('pane'))
  })

  it('stays where it is inside a pane', () => {
    element('inside').focus()
    enterContentPane()
    expect(document.activeElement).toBe(element('inside'))
  })

  it('does nothing on a screen without a pane', () => {
    document.body.innerHTML = '<button id="outside"></button>'
    enterContentPane()
    expect(document.activeElement).toBe(document.body)
  })
})

describe('inContentPane', () => {
  it('is true on a pane and inside it, and false elsewhere', () => {
    element('pane').focus()
    expect(inContentPane()).toBe(true)
    element('inside').focus()
    expect(inContentPane()).toBe(true)
    element('outside').focus()
    expect(inContentPane()).toBe(false)
  })
})

describe('leaveContentPane', () => {
  it('gives focus back to the page from inside a pane', () => {
    element('inside').focus()
    leaveContentPane()
    expect(document.activeElement).toBe(document.body)
  })

  it('leaves focus outside a pane alone', () => {
    element('outside').focus()
    leaveContentPane()
    expect(document.activeElement).toBe(element('outside'))
  })
})

describe('keepContentFocus', () => {
  const replacePane = () => {
    element('pane').outerHTML = '<div id="rebuilt" tabindex="-1" data-arrow-scroll></div>'
  }

  it('goes back into the pane when the move rebuilt it', async () => {
    element('pane').focus()
    await keepContentFocus(replacePane)
    expect(document.activeElement).toBe(element('rebuilt'))
  })

  it('leaves focus outside a pane where it was', async () => {
    element('outside').focus()
    await keepContentFocus(replacePane)
    expect(document.activeElement).toBe(element('outside'))
  })
})
