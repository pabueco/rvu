<script setup lang="ts">
import { withoutUploadPlaceholders } from '@core/compose/attachments'
import { errorText } from '~/lib/errorText'
import { copyText, openExternal } from '~/platform/tauri'

/** For a file CodeComms can't upload: the text goes to the clipboard and GitHub opens to take it. */
const props = defineProps<{
  /** Why the file has to go through GitHub. */
  reason: string
  text: string
  webUrl: string
}>()
const open = defineModel<boolean>('open', { required: true })

const error = ref<string | null>(null)

// Cleared on close rather than on open: a failed browser start reopens the dialog to show its error.
watch(open, isOpen => {
  if (!isOpen) error.value = null
})

async function continueOnGitHub() {
  error.value = null
  try {
    await copyText(withoutUploadPlaceholders(props.text))
    // Starting a browser can take a while, and there's nothing left to do here.
    open.value = false
    await openExternal(props.webUrl)
  } catch (e) {
    open.value = true
    error.value = errorText(e)
  }
}
</script>

<template>
  <UModal v-model:open="open" title="Continue on GitHub" :description="reason">
    <template #body>
      <div class="space-y-3 text-sm">
        <p>Your text gets copied, and GitHub opens where it goes. Paste the text there and add your file.</p>
        <p v-if="error" class="text-sm text-error" role="alert">
          {{ error }}
        </p>

        <div class="flex justify-end gap-2">
          <UButton label="Cancel" variant="ghost" color="neutral" @click="open = false" />
          <UButton label="Copy text and open GitHub" @click="continueOnGitHub" />
        </div>
      </div>
    </template>
  </UModal>
</template>
