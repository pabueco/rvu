// macOS autocorrect opens a suggestion bubble over a picker's list and swallows ↑/↓. Nuxt UI's input
// type leaves out autocorrect and spellcheck, though its inputs pass them on to the <input>. Naming
// the object lets them through, where an inline literal would fail TypeScript's check for unknown keys.
export const searchInputAttrs = { autocomplete: 'off', autocorrect: 'off', spellcheck: false }
