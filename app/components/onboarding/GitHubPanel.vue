<script setup lang="ts">
import type { GhStatus } from '~/platform/tauri'

const props = defineProps<{
  status: GhStatus
  checking: boolean
  /**
   * Only checks when asked. For a token GitHub rejected: checking again reopens the
   * workspace, which would take the panel down and back up every few seconds.
   */
  manual?: boolean
}>()
const emit = defineEmits<{ retry: [] }>()

const POLL_MS = 3000
const TITLE = 'Set up rvu'
const DESCRIPTION = 'rvu has no login of its own. It uses your GitHub CLI session.'

const copy = useCopy()
const windowFocused = useWindowFocus()

const instructions = computed(() => {
  if (!props.status.installed) {
    return { title: 'Install the GitHub CLI and log in', commands: ['brew install gh', 'gh auth login'] }
  }
  return { title: 'Log in to the GitHub CLI', commands: ['gh auth login'] }
})

const runLine = computed(() =>
  instructions.value.commands.length === 1 ? 'Run this in a terminal.' : 'Run these in a terminal.',
)

const hint = computed(() => (props.manual ? undefined : 'Checks again when you come back to rvu'))
// Polls would make the button blink every few seconds, so only an asked-for check shows.
const checkingShown = computed(() => props.manual && props.checking)

// A check still going when the next one is due would only race it.
function poll() {
  if (!props.checking) emit('retry')
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  if (!props.manual) timer = setInterval(poll, POLL_MS)
})
onUnmounted(() => clearInterval(timer))

watch(windowFocused, focused => {
  if (focused && !props.manual) poll()
})
</script>

<template>
  <UModal :open="true" :dismissible="false" :title="TITLE" :description="DESCRIPTION" :ui="{ content: 'divide-y-0' }">
    <template #content>
      <header class="px-6 pt-5 pb-4">
        <OnboardingHeading :title="TITLE" :description="DESCRIPTION" />
      </header>

      <div class="space-y-3 px-6 pb-5 text-sm">
        <div>
          <h3 class="text-base font-semibold text-highlighted">{{ instructions.title }}</h3>
          <p class="text-muted">{{ runLine }}</p>
        </div>

        <div
          v-for="command in instructions.commands"
          :key="command"
          class="flex items-center justify-between gap-3 rounded-md border border-default bg-muted py-1.5 ps-3 pe-1.5 font-mono select-text"
        >
          <span>
            <span class="me-2 text-dimmed select-none" aria-hidden="true">$</span>
            <span>{{ command }}</span>
          </span>
          <UButton label="Copy" size="xs" variant="outline" color="neutral" @click="copy(command, 'command')" />
        </div>

        <p v-if="status.message" class="whitespace-pre-wrap text-muted select-text">{{ status.message }}</p>

        <p v-if="!manual" class="flex items-center gap-2 text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin text-primary" />
          Looking for your login. This moves on by itself.
        </p>
      </div>

      <OnboardingFooter :hint="hint">
        <UButton label="Check now" variant="soft" color="neutral" :loading="checkingShown" @click="emit('retry')" />
      </OnboardingFooter>
    </template>
  </UModal>
</template>
