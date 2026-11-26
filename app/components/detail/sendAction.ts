// Lives in a .ts file because typed lint can't read types exported from a .vue file.

/** One way to send a reply or comment, as `SendButton` and the reply box's buttons offer it. */
export interface SendAction {
  id: string
  label: string
  tooltip: string
  run: () => unknown
}
