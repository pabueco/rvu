/** A comment or finding an action was given to work on. */
export interface ItemRef {
  kind: 'comment' | 'finding'
  key: string
}
