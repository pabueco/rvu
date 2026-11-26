import type { ShortcutId } from '~/lib/shortcuts'
import { revealInFinder } from '~/platform/tauri'
import { useCopy } from './useCopy'
import { useEditor } from './useEditor'

/** What can be done with a worktree's folder, wherever one is shown. */
export function useWorktreeActions() {
  const editor = useEditor()
  const copy = useCopy()

  const openFolder = (path: string) => void editor.open({ folder: path })
  const reveal = (path: string) => void revealInFinder(path)
  const copyPath = (path: string) => void copy(path, 'path')

  /** For a dropdown or context menu. `openShortcut` is shown next to opening, where it has one. */
  const menuFor = (path: string, openShortcut?: ShortcutId) => [
    [
      {
        label: `Open in ${editor.label.value}`,
        icon: 'i-lucide-code',
        shortcut: openShortcut,
        onSelect: () => openFolder(path),
      },
      { label: 'Reveal in Finder', icon: 'i-lucide-folder-open', onSelect: () => reveal(path) },
      { label: 'Copy path', icon: 'i-lucide-copy', onSelect: () => copyPath(path) },
    ],
  ]

  return { editorLabel: editor.label, openFolder, reveal, copyPath, menuFor }
}
