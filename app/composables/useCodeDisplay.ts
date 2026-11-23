import { DEFAULT_CODE_DISPLAY, type CodeDisplay } from '~/codeDisplay'
import { services, whenReady } from './useWorkspace'

const CODE_DISPLAY_SETTING = 'codeDisplay'

const codeDisplay = shallowRef<CodeDisplay>(DEFAULT_CODE_DISPLAY)

async function setCodeDisplay(changes: Partial<CodeDisplay>) {
  codeDisplay.value = { ...codeDisplay.value, ...changes }
  await services().store.setSetting(CODE_DISPLAY_SETTING, codeDisplay.value)
}

// Settings added later fall back to their defaults.
whenReady(async () => {
  codeDisplay.value = {
    ...DEFAULT_CODE_DISPLAY,
    ...(await services().store.getSetting<Partial<CodeDisplay>>(CODE_DISPLAY_SETTING)),
  }
})

/** How code looks: the diff settings and the code font. */
export function useCodeDisplay() {
  return { codeDisplay, setCodeDisplay }
}
