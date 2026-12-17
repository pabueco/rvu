/** One way to go on in `ChoiceDialog`. */
export interface Choice {
  key: string
  label: string
  icon: string
  /** Small, at the end of its line. */
  note?: string
  /** The folder it's about, in place of a note. */
  folder?: string
  pick: () => void
}
