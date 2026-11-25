import { canUseWASM, type FileDiffOptions, type ThemeTypes } from '@pierre/diffs'

export type DiffLayout = 'auto' | 'split' | 'stacked'
export type ChangeMarkers = 'bars' | 'classic' | 'none'
export type ChangedWords = 'word-alt' | 'char' | 'none'
export type CommentPlacement = 'beside' | 'inline'

/** How code looks: diffs, and the code font everywhere. */
export interface CodeDisplay {
  layout: DiffLayout
  markers: ChangeMarkers
  changedWords: ChangedWords
  wrap: boolean
  backgrounds: boolean
  lineNumbers: boolean
  /** Where review threads sit in a file's diff. */
  comments: CommentPlacement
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
  comments: 'beside',
  font: '',
  fontFeatures: '',
}

/** Settings added later fall back to their defaults. */
export function storedCodeDisplay(stored: Partial<CodeDisplay> | null): CodeDisplay {
  return { ...DEFAULT_CODE_DISPLAY, ...stored }
}

const CALT = /^["']calt["']/
const LIGATURES_OFF = '"calt" 0'

/** Whether a font-feature-settings value leaves the code font's ligatures on. */
export function ligaturesOn(features: string): boolean {
  return !featureList(features).some(feature => CALT.test(feature) && /\s(0|off)$/.test(feature))
}

/** The same value with ligatures turned on or off, keeping every other feature. */
export function withLigatures(features: string, on: boolean): string {
  const others = featureList(features).filter(feature => !CALT.test(feature))
  return (on ? others : [LIGATURES_OFF, ...others]).join(', ')
}

/** `normal` means no features, so it goes once there are others. */
const featureList = (features: string) =>
  features
    .split(',')
    .map(feature => feature.trim())
    .filter(feature => feature && feature !== 'normal')

/** Below this, in CSS pixels, two columns of code get too narrow to read, so `auto` stacks them. */
export const SPLIT_MIN_WIDTH = 880

export function diffStyleFor(layout: DiffLayout, width: number): 'split' | 'unified' {
  if (layout === 'auto') return width >= SPLIT_MIN_WIDTH ? 'split' : 'unified'
  return layout === 'split' ? 'split' : 'unified'
}

/** The column for comments beside the diff: 320px of cards and a 24px gap. */
export const COMMENT_COLUMN_WIDTH = 344
/** Below this much room for the code itself, comments move between the lines instead. */
export const MIN_CODE_WIDTH_BESIDE = 560

export function commentPlacementFor(setting: CommentPlacement, width: number): CommentPlacement {
  return setting === 'beside' && width - COMMENT_COLUMN_WIDTH >= MIN_CODE_WIDTH_BESIDE ? 'beside' : 'inline'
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
export function diffOptions<LAnnotation = undefined>(
  display: CodeDisplay,
  diffStyle: 'split' | 'unified',
  themeType: ThemeTypes,
  canExpand: boolean,
): FileDiffOptions<LAnnotation, undefined> {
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
