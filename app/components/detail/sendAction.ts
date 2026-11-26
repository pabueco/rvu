/** One way to send a reply or comment, as `SendButton` and the reply box's buttons offer it. */
export interface SendAction {
  id: string
  label: string
  tooltip: string
  run: () => unknown
}
