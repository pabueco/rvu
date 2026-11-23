import {
  DEFAULT_EDITOR,
  editorEnv,
  editorLabel,
  editorLaunch,
  editorProgram,
  editorSettingFrom,
  vscodeLink,
  type EditorSetting,
  type EditorTarget,
} from '@core/domain/editor'
import { EDITOR_NOT_FOUND, editorOpen, openExternal } from '~/platform/tauri'
import { services, whenReady } from './useWorkspace'

const EDITOR_SETTING = 'editor'

const setting = shallowRef<EditorSetting>(DEFAULT_EDITOR)

whenReady(async () => {
  setting.value = editorSettingFrom(await services().store.getSetting<unknown>(EDITOR_SETTING))
})

async function setEditor(next: EditorSetting) {
  setting.value = next
  await services().store.setSetting(EDITOR_SETTING, next)
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The editor files and worktrees open in, chosen in Settings › Code. */
export function useEditor() {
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

  return { setting, setEditor, label, open }
}
