import { editorEnv, editorLabel, editorLaunch, editorProgram, vscodeLink, type EditorTarget } from '@core/domain/editor'
import { errorText } from '~/lib/errorText'
import { EDITOR_NOT_FOUND, editorOpen, openExternal } from '~/platform/tauri'
import { editorPreference } from './preferences/settings'
import { whenReady } from './workspace/services'

const setting = editorPreference.ref
let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(editorPreference.load)
}

/** The editor files and worktrees open in, chosen in Settings › Code. */
export function useEditor() {
  init()
  const toast = useToast()
  const label = computed(() => editorLabel(setting.value))

  /** Says what went wrong, as there's nothing else to see when an editor doesn't open. */
  async function open(target: EditorTarget) {
    const current = setting.value
    if (current.kind === 'custom' && !current.command.trim()) {
      toast.add({ title: 'Write the command that opens your editor in Settings › Code.', color: 'error' })
      return
    }
    try {
      await editorOpen(editorLaunch(current, target), target.folder, editorEnv(target))
    } catch (e) {
      const message = errorText(e)
      // VS Code opens links even without its `code` command, just not always in the folder's window.
      if (message === EDITOR_NOT_FOUND && current.kind === 'preset' && current.id === 'vscode') {
        await openExternal(vscodeLink(target))
        return
      }
      const title =
        message === EDITOR_NOT_FOUND
          ? `Couldn’t find the ${editorProgram(current)} command. Install it from ${label.value}, or pick another editor in Settings › Code.`
          : `Couldn’t open ${label.value}: ${message}`
      toast.add({ title, color: 'error' })
    }
  }

  return { label, open }
}
