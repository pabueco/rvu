// Lives in a .ts file because typed lint can't read types exported from a .vue file.

/** What `MarkdownEditor` does for its parent, through a template ref. */
export interface EditorHandle {
  focus(): void
  focusEnd(): void
  appendBlock(text: string): void
  insertBlock(text: string): void
  insertParagraph(text: string, from: number, to: number): number
  replacePlaceholder(placeholder: string, insert: string): boolean
}
