import { canUseWASM, type FileDiffOptions, type ThemeTypes } from '@pierre/diffs'

export type DiffLayout = 'auto' | 'split' | 'stacked'
export type ChangeMarkers = 'bars' | 'classic' | 'none'
export type ChangedWords = 'word-alt' | 'char' | 'none'

/** How code looks: diffs, and the code font everywhere. */
export interface CodeDisplay {
  layout: DiffLayout
  markers: ChangeMarkers
  changedWords: ChangedWords
  wrap: boolean
  backgrounds: boolean
  lineNumbers: boolean
  /** A CSS font-family list. Empty is the app's default monospace stack. */
  font: string
  /** A CSS font-feature-settings value. Empty is `normal`. */
  fontFeatures: string
}

export const DEFAULT_CODE_DISPLAY: CodeDisplay = {
  layout: 'auto',
  markers: 'bars',
  changedWords: 'word-alt',
  wrap: true,
  backgrounds: true,
  lineNumbers: true,
  font: '',
  fontFeatures: '',
}

/** Below this, in CSS pixels, two columns of code get too narrow to read, so `auto` stacks them. */
export const SPLIT_MIN_WIDTH = 880

export function diffStyleFor(layout: DiffLayout, width: number): 'split' | 'unified' {
  if (layout === 'auto') return width >= SPLIT_MIN_WIDTH ? 'split' : 'unified'
  return layout === 'split' ? 'split' : 'unified'
}

/**
 * Highlights is faster and needs no grammar downloads. It needs WebAssembly, which the
 * CSP has to allow with `'wasm-unsafe-eval'`. Without it, Shiki highlights instead.
 */
const highlighter = canUseWASM() ? 'highlights' : 'shiki-js'

/**
 * The renderer's options for these settings. Everything else about a diff is fixed here.
 * The hidden lines' separator offers to show them, so it's only that one where it can.
 */
export function diffOptions(display: CodeDisplay, diffStyle: 'split' | 'unified', themeType: ThemeTypes, canExpand: boolean): FileDiffOptions<undefined, undefined> {
  return {
    theme: { dark: 'pierre-dark', light: 'pierre-light' },
    themeType,
    preferredHighlighter: highlighter,
    diffStyle,
    diffIndicators: display.markers,
    lineDiffType: display.changedWords,
    overflow: display.wrap ? 'wrap' : 'scroll',
    disableBackground: !display.backgrounds,
    disableLineNumbers: !display.lineNumbers,
    hunkSeparators: canExpand ? 'line-info' : 'simple',
    disableFileHeader: true,
  }
}
