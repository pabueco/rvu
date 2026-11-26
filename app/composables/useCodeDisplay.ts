import { DEFAULT_CODE_DISPLAY, storedCodeDisplay, type CodeDisplay } from '~/codeDisplay'
import { services, whenReady } from './workspace/services'

const CODE_DISPLAY_SETTING = 'codeDisplay'

const codeDisplay = shallowRef<CodeDisplay>(DEFAULT_CODE_DISPLAY)

async function setCodeDisplay(changes: Partial<CodeDisplay>) {
  codeDisplay.value = { ...codeDisplay.value, ...changes }
  await services().store.setSetting(CODE_DISPLAY_SETTING, codeDisplay.value)
}

whenReady(async () => {
  codeDisplay.value = storedCodeDisplay(await services().store.getSetting<Partial<CodeDisplay>>(CODE_DISPLAY_SETTING))
})

/** How code looks: the diff settings and the code font. */
export function useCodeDisplay() {
  return { codeDisplay, setCodeDisplay }
}
