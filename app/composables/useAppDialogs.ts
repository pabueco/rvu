const settingsOpen = ref(false)
const helpOpen = ref(false)
const shortcutsOpen = ref(false)
const commandBarOpen = ref(false)

/** Dialogs that shortcuts and buttons in different places all need to reach. */
export function useAppDialogs() {
  return { settingsOpen, helpOpen, shortcutsOpen, commandBarOpen }
}
