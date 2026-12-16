<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import { canToggleResolved } from '@core/domain/types'
import { canMarkDone } from '~/composables/workspace/threadActions'
import { errorText } from '~/lib/errorText'

/**
 * Resolve and Mark done look alike but reach different people: one changes the thread on
 * GitHub for everyone, the other only hides it for the viewer. The tooltips say so.
 */
const props = defineProps<{ view: ThreadView }>()
const emit = defineEmits<{ error: [message: string | null] }>()

const navigation = useThreadNavigation()

const resolved = computed(() => props.view.thread.isResolved)
// Shows at once without waiting for GitHub, which reports a failure as a toast.
const toggleResolved = () => navigation.toggleResolved(props.view)

const markingDone = ref(false)
async function toggleDone() {
  markingDone.value = true
  emit('error', null)
  try {
    await navigation.toggleDone(props.view)
  } catch (e) {
    emit('error', errorText(e))
  } finally {
    markingDone.value = false
  }
}
</script>

<template>
  <AppTooltip
    v-if="canToggleResolved(view.thread)"
    shortcut="resolve"
    :text="resolved ? 'Opens the thread again on GitHub.' : 'Closes the thread on GitHub, for everyone.'"
  >
    <UButton :label="resolved ? 'Unresolve' : 'Resolve'" variant="outline" color="neutral" @click="toggleResolved" />
  </AppTooltip>
  <AppTooltip
    v-if="canMarkDone(view)"
    shortcut="markDone"
    :text="view.overridden ? undefined : 'Only for you: hides it until someone writes again. GitHub doesn’t change.'"
  >
    <UButton
      :label="view.overridden ? 'Undo done' : 'Mark done'"
      variant="ghost"
      color="neutral"
      :loading="markingDone"
      @click="toggleDone"
    />
  </AppTooltip>
</template>
