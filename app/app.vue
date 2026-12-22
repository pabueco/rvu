<script setup lang="ts">
import { HotkeysProvider } from '@tanstack/vue-hotkeys'
import { errorText } from '~/lib/errorText'
import { refuseStrayDrop } from '~/lib/strayDrops'
import { ghStatus, insideMenuBarPanel, insideTauri, openExternal, type GhStatus } from '~/platform/tauri'

const { phase, failure, start } = useWorkspace()

// The panel only shows what the main window sends it, so it never starts anything.
const isPanel = insideMenuBarPanel()

// Starting these registers their startup work, which `start` then runs in this order.
if (!isPanel) {
  useDrafts()
  useTheme()
  useNotifications()
  useLlm()
  useStackNames()
  useMenuBar()
  useActionRuns()
  useAgentQuestions()
  useEditor()
  useCodeDisplay()
  useWorktrees()
  useWorktreesPage()
  useFiles()
  useStacks()
  usePrSelection()
  useDocuments()
  usePrActions()
}

// Here rather than in the shell, so a broken release can still be replaced from the
// setup and error screens.
if (!isPanel && insideTauri()) useUpdates()

const toast = useToast()

const status = ref<GhStatus | null>(null)
const checking = ref(false)
const error = ref<string | null>(null)

const ready = computed(() => status.value?.installed && status.value.loggedIn)

async function check() {
  checking.value = true
  error.value = null
  try {
    status.value = await ghStatus()
    if (ready.value) reportStartFailures(await start())
  } catch (e) {
    error.value = String(e)
  } finally {
    checking.value = false
  }
}

// The app stays open without the feature, so it says what didn't start.
function reportStartFailures(failures: unknown[]) {
  for (const cause of failures) {
    console.error('A feature failed to start', cause)
    toast.add({ title: 'Part of the app couldn’t start', description: errorText(cause), color: 'error' })
  }
}

// Rendered comments are full of links, and following one inside the app would
// replace the app with a web page. Every link goes to the system browser.
function onDocumentClick(event: MouseEvent) {
  if (!(event.target instanceof Element)) return
  const link = event.target.closest('a[href]')
  if (!link) return
  event.preventDefault()
  void openExternal((link as HTMLAnchorElement).href)
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  // On the window, so everything on the page gets to take a drop first.
  window.addEventListener('dragover', refuseStrayDrop)
  window.addEventListener('drop', refuseStrayDrop)
  if (isPanel) return
  if (insideTauri()) void check()
  else error.value = 'rvu needs the desktop shell. Start it with `pnpm dev`.'
})

// GitHub rejected the token, so `gh` looks logged in but isn't usable.
const rejected = computed<GhStatus | null>(() =>
  phase.value === 'auth_failed' && status.value ? { ...status.value, loggedIn: false, message: failure.value } : null,
)
</script>

<template>
  <HotkeysProvider :default-options="{ hotkey: { timeout: 1500 } }">
    <UApp :tooltip="{ delayDuration: 400 }">
      <LazyMenubarTrayPanel v-if="isPanel" />
      <main v-else-if="error" class="h-full flex items-center justify-center p-8 text-sm text-muted select-text">
        {{ error }}
      </main>
      <template v-else-if="status">
        <OnboardingGitHubPanel v-if="!ready" :status="status" :checking="checking" @retry="check" />
        <OnboardingGitHubPanel v-else-if="rejected" :status="rejected" :checking="checking" manual @retry="check" />
        <main
          v-else-if="phase === 'failed'"
          class="h-full flex items-center justify-center p-8 text-sm text-muted select-text"
        >
          {{ failure }}
        </main>
        <LazyAppShell v-else-if="phase === 'ready'" />
      </template>
      <ActionsQuitDialog v-if="!isPanel" />
    </UApp>
  </HotkeysProvider>
</template>
