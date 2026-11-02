<script setup lang="ts">
const open = defineModel<boolean>('open', { required: true })
const { ignoredLogins, setIgnoredLogins } = useWorkspace()
const { autoSend, setAutoSend } = useDrafts()

const ignored = ref('')
watch(open, (isOpen) => {
  if (isOpen) ignored.value = ignoredLogins.value.join(', ')
})

async function save() {
  const logins = ignored.value.split(/[\s,]+/).map(l => l.replace(/^@/, '')).filter(Boolean)
  await setIgnoredLogins([...new Set(logins)])
  open.value = false
}
</script>

<template>
  <UModal v-model:open="open" title="Settings" description="Stored on this machine only.">
    <template #body>
      <form class="space-y-4" @submit.prevent="save">
        <UCheckbox
          :model-value="autoSend"
          label="Send queued drafts automatically after a push"
          description="Pushes that look like a restack still ask first."
          @update:model-value="setAutoSend($event === true)"
        />
        <UFormField
          label="Ignored people"
          help="Their comments never put a thread in your inbox. Separate logins with commas."
        >
          <UInput
            v-model="ignored"
            class="w-full"
            placeholder="some-bot, another-login"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
        </UFormField>
        <div class="flex justify-end">
          <UButton type="submit" label="Save" />
        </div>
      </form>
    </template>
  </UModal>
</template>
