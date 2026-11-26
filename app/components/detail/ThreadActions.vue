<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import { canToggleResolved } from '@core/domain/types'
import { errorText } from '~/lib/errorText'

/**
 * Resolve and Mark done look alike but reach different people: one changes the thread on
 * GitHub for everyone, the other only hides it for the viewer. The tooltips say so.
 */
const props = defineProps<{ view: ThreadView }>()
const emit = defineEmits<{ error: [message: string | null] }>()

const { setResolved, markDone, clearOverride } = useWorkspace()

const busy = ref<'resolve' | 'done' | null>(null)

async function run(what: 'resolve' | 'done', action: () => Promise<void>) {
  busy.value = what
  emit('error', null)
  try {
    await action()
  } catch (e) {
    emit('error', errorText(e))
  } finally {
    busy.value = null
  }
}

const resolved = computed(() => props.view.thread.isResolved)
const toggleResolved = () => run('resolve', () => setResolved(props.view, !resolved.value))
const toggleDone = () => run('done', () => (props.view.overridden ? clearOverride(props.view) : markDone(props.view)))
</script>

<template>
  <AppTooltip
    v-if="canToggleResolved(view.thread)"
    shortcut="resolve"
    :text="resolved ? 'Opens the thread again on GitHub.' : 'Closes the thread on GitHub, for everyone.'"
  >
    <UButton
      :label="resolved ? 'Unresolve' : 'Resolve'"
      variant="outline"
      color="neutral"
      :loading="busy === 'resolve'"
      @click="toggleResolved"
    />
  </AppTooltip>
  <AppTooltip
    v-if="!resolved"
    shortcut="markDone"
    :text="view.overridden ? undefined : 'Only for you: hides it until someone writes again. GitHub doesn’t change.'"
  >
    <UButton
      :label="view.overridden ? 'Undo done' : 'Mark done'"
      variant="ghost"
      color="neutral"
      :loading="busy === 'done'"
      @click="toggleDone"
    />
  </AppTooltip>
</template>
