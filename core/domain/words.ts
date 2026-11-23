/** A count with its noun, which takes an `s` unless there's one: "1 file", "2 files". */
export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
