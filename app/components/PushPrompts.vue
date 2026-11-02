<script setup lang="ts">
const { prompts, autoSend, sendingPrs, sendPrompt, dismissPrompt, setAutoSend } = useDrafts()

// With auto-send on, only restacks are left waiting here.
const visible = computed(() => prompts.value.filter(p => !autoSend.value || p.looksLikeRestack))
</script>

<template>
  <div v-if="visible.length" class="border-b border-default" role="region" aria-label="Pushes detected">
    <div
      v-for="prompt in visible"
      :key="prompt.prKey"
      class="flex flex-wrap items-center gap-x-3 gap-y-1 bg-primary/10 px-3 py-2 text-[13px]"
      role="alert"
    >
      <UIcon name="i-lucide-git-commit-horizontal" class="size-4 text-primary shrink-0" />
      <span class="font-medium text-highlighted">
        Push detected on #{{ prompt.pr.number }}, send {{ prompt.drafts.length }} {{ prompt.drafts.length === 1 ? 'draft' : 'drafts' }}?
      </span>
      <span v-if="prompt.looksLikeRestack" class="text-xs text-warning">
        This looks like a restack: the diff is the same size, so your fix may not be in yet.
      </span>
      <span class="flex-1" />
      <UCheckbox
        v-if="!prompt.looksLikeRestack"
        :model-value="autoSend"
        label="Send automatically in future"
        size="sm"
        @update:model-value="setAutoSend($event === true)"
      />
      <UButton label="Not now" size="xs" variant="ghost" color="neutral" @click="dismissPrompt(prompt)" />
      <UButton label="Send" size="xs" :loading="sendingPrs[prompt.prKey]" @click="sendPrompt(prompt)" />
    </div>
  </div>
</template>
