import { editorTargetFor, type TerminalLink } from '@core/actions/terminalLinks'
import { isMarkdownPath } from '@core/documents/documents'
import { openExternal } from '~/platform/tauri'
import { useDocuments } from './useDocuments'
import { useEditor } from './useEditor'

/** Where a ⌘-clicked terminal link goes: the browser, Documents for markdown, and the editor for any other file. */
export function useTerminalLinks() {
  const documents = useDocuments()
  const editor = useEditor()

  /** `folder` is the run's, so a file in it opens with its project in the editor. */
  function open(link: TerminalLink, folder: string | null) {
    if (link.kind === 'web') void openExternal(link.url)
    else if (isMarkdownPath(link.path)) void documents.open(link.path, 'full')
    else void editor.open(editorTargetFor(link.path, link.line, folder))
  }

  return { open }
}
