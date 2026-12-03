/** A count with its noun, which takes an `s` unless there's one: "1 file", "2 files". */
export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/**
 * The first letter capitalized, past any leading punctuation, as CSS `::first-letter` would.
 * Done in text rather than CSS because WebKit paints find's highlights one character off in
 * text that has a `::first-letter`.
 */
export const capitalizeFirst = (text: string) =>
  text.replace(/^(\p{P}*)(\p{L})/u, (_, lead: string, letter: string) => lead + letter.toUpperCase())
