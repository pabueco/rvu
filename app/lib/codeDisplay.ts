import {
  canUseWASM,
  type FileDiffMetadata,
  type FileDiffOptions,
  type HighlighterTypes,
  type ThemeTypes,
} from '@pierre/diffs'
import { themes } from '@pierre/theming/themes'

export type DiffLayout = 'auto' | 'split' | 'stacked'
export type ChangeMarkers = 'bars' | 'classic' | 'none'
export type ChangedWords = 'word-alt' | 'char' | 'none'
export type CommentPlacement = 'auto' | 'beside' | 'inline'

/** How code looks: diffs and their theme, and the code font everywhere. */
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
  /** The names of Pierre's themes to show code in, one for each of the app's looks. */
  lightTheme: string
  darkTheme: string
  /** Whether code sits on its theme's background instead of the app's. */
  themeBackground: boolean
}

export const DEFAULT_CODE_DISPLAY: CodeDisplay = {
  layout: 'auto',
  markers: 'bars',
  changedWords: 'word-alt',
  wrap: true,
  backgrounds: true,
  lineNumbers: true,
  comments: 'auto',
  font: '',
  fontFeatures: '',
  lightTheme: 'pierre-light-soft',
  darkTheme: 'pierre-dark-soft',
  themeBackground: false,
}

/** Pierre tags each theme as one of these, and the app's look picks between them. */
export type ColorScheme = 'light' | 'dark'

interface CodeTheme {
  name: string
  label: string
}

/** Every theme Pierre ships for that look, in Pierre's order. */
export function codeThemes(scheme: ColorScheme): CodeTheme[] {
  return themes.getThemes({ colorScheme: scheme }).map(theme => ({
    name: theme.name,
    label: theme.displayName ?? titleCase(theme.name),
  }))
}

/** Pierre has no display name for the themes it takes from Shiki. */
const titleCase = (name: string) =>
  name
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')

/** A saved theme Pierre no longer ships, or one for the other look, would leave code unreadable. */
function shownTheme(name: string, scheme: ColorScheme): string {
  if (themes.getTheme(name)?.colorScheme === scheme) return name
  return scheme === 'light' ? DEFAULT_CODE_DISPLAY.lightTheme : DEFAULT_CODE_DISPLAY.darkTheme
}

/** The theme code shows in on that look. */
export function shownThemeFor(display: CodeDisplay, scheme: ColorScheme): string {
  return scheme === 'light' ? shownTheme(display.lightTheme, 'light') : shownTheme(display.darkTheme, 'dark')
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

const MARKUP_EXTENSIONS = new Set(['svelte', 'vue', 'astro', 'html', 'htm'])

/**
 * The highlighter reads a markup file's code only after the tag that opens its block, such as
 * `<script lang="ts">`, which is usually outside the patch. So these load both whole files when
 * the diff opens, instead of when lines are shown. Added and removed files are whole already.
 */
export function shouldLoadUpFront(diff: Pick<FileDiffMetadata, 'name' | 'type' | 'isPartial'>): boolean {
  if (!diff.isPartial) return false
  if (diff.type !== 'change' && diff.type !== 'rename-changed') return false
  const extension = diff.name.split('.').pop()?.toLowerCase() ?? ''
  return MARKUP_EXTENSIONS.has(extension)
}

/** The column for comments beside the diff, in CSS pixels. The viewer drags it between these. */
export const COMMENT_COLUMN = { default: 380, min: 300, max: 640 }
/** Between the code and the column, where the handle to resize it sits. */
export const COMMENT_GAP = 24
/** Below this much room for the code itself, `auto` moves comments between the lines. */
export const MIN_CODE_WIDTH_BESIDE = 560

type CommentLayout = { placement: 'inline' } | { placement: 'beside'; column: number }

/** On `auto`, the column gives up width before the comments move between the lines. */
export function commentLayoutFor(
  setting: CommentPlacement,
  width: number,
  wanted: number,
  { gap, minWidth } = { gap: COMMENT_GAP, minWidth: MIN_CODE_WIDTH_BESIDE },
): CommentLayout {
  if (setting === 'inline') return { placement: 'inline' }
  const room = width - minWidth - gap
  if (setting === 'auto' && room < COMMENT_COLUMN.min) return { placement: 'inline' }
  return { placement: 'beside', column: Math.max(COMMENT_COLUMN.min, Math.min(wanted, room)) }
}

/**
 * Highlights is faster and needs no grammar downloads. It needs WebAssembly, which the
 * CSP has to allow with `'wasm-unsafe-eval'`. Without it, Shiki highlights instead.
 */
export const CODE_HIGHLIGHTER: HighlighterTypes = canUseWASM() ? 'highlights' : 'shiki-js'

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
    theme: { light: shownThemeFor(display, 'light'), dark: shownThemeFor(display, 'dark') },
    themeType,
    preferredHighlighter: CODE_HIGHLIGHTER,
    diffStyle,
    diffIndicators: display.markers,
    lineDiffType: display.changedWords,
    overflow: display.wrap ? 'wrap' : 'scroll',
    disableBackground: !display.backgrounds,
    disableLineNumbers: !display.lineNumbers,
    hunkSeparators: canExpand ? 'line-info' : 'simple',
    // A few lines at a time, and both ways from the hidden lines' count. Shift-click still shows the whole gap.
    expansionLineCount: 20,
    disableFileHeader: true,
  }
}
