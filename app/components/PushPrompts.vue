<script setup lang="ts">
import { previewOf } from '@core/domain/preview'
import { draftLocation, type PushPrompt } from '@core/drafts/drafts'

const MAX_PREVIEWS = 3

const { prompts, autoSend, sendingPrs, failedPromptSend, sendPrompt, dismissPrompt, setAutoSend } = useDrafts()
const { threads, titleParser, openThread, select } = useWorkspace()
const toast = useToast()

function describe(prompt: PushPrompt) {
  const parsed = titleParser.value(prompt.pr.title)
  return {
    prompt,
    title: parsed.description,
    conventional: Boolean(parsed.type),
    drafts: prompt.drafts.slice(0, MAX_PREVIEWS).map((draft) => {
      const view = threads.value.find(t => t.thread.key === draft.threadKey) ?? null
      return { draft, view, where: draftLocation(view?.thread), preview: previewOf(draft.body) }
    }),
    more: Math.max(0, prompt.drafts.length - MAX_PREVIEWS),
  }
}

// With auto-send on, only restacks are left waiting here.
const visible = computed(() => prompts.value.filter(p => !autoSend.value || p.looksLikeRestack).map(describe))

watch(failedPromptSend, (failed) => {
  if (!failed) return
  toast.add({
    title: failed.count === 1 ? 'A draft wasn’t sent' : `${failed.count} drafts weren’t sent`,
    description: 'See Drafts for the reason.',
    color: 'error',
  })
})
</script>

<template>
  <div v-if="visible.length" class="border-b border-default" role="region" aria-label="Pushes detected">
    <div
      v-for="{ prompt, title, conventional, drafts, more } in visible"
      :key="prompt.prKey"
      class="bg-primary/10 px-3 py-2 text-[13px]"
      role="alert"
    >
      <div class="flex items-center gap-3">
        <UIcon name="i-lucide-git-commit-horizontal" class="size-4 text-primary shrink-0" />
        <span class="flex min-w-0 font-medium text-highlighted">
          <span class="shrink-0 whitespace-pre">Push detected on </span>
          <button
            type="button"
            class="min-w-0 truncate hover:underline"
            :class="{ 'first-letter:uppercase': conventional }"
            :title="`${prompt.pr.repo}#${prompt.pr.number}: ${prompt.pr.title}`"
            @click="select({ kind: 'pr', prKey: prompt.prKey })"
          >{{ title }}</button>
          <span class="shrink-0">, send {{ prompt.drafts.length }} {{ prompt.drafts.length === 1 ? 'draft' : 'drafts' }}?</span>
        </span>
        <!-- No width of its own, so it takes what's left and the headline keeps its space. -->
        <span class="flex min-w-0 flex-1 basis-0 items-center gap-1.5 text-xs">
          <template v-for="(item, index) in drafts" :key="item.draft.threadKey">
            <span v-if="index" class="shrink-0 text-dimmed" aria-hidden="true">·</span>
            <button
              type="button"
              class="min-w-0 truncate text-muted enabled:hover:text-default"
              :disabled="!item.view"
              :title="item.draft.body"
              @click="item.view && openThread(item.view)"
            >
              {{ item.where }}: <span class="text-dimmed">{{ item.preview }}</span>
            </button>
          </template>
          <span v-if="more" class="shrink-0 text-dimmed">+{{ more }} more</span>
        </span>
        <UCheckbox
          v-if="!prompt.looksLikeRestack"
          :model-value="autoSend"
          label="Send automatically in future"
          size="sm"
          class="shrink-0 whitespace-nowrap"
          @update:model-value="setAutoSend($event === true)"
        />
        <AppTooltip text="Ask again after the next push">
          <UButton
            label="Not now"
            size="xs"
            variant="ghost"
            color="neutral"
            class="shrink-0"
            @click="dismissPrompt(prompt)"
          />
        </AppTooltip>
        <UButton label="Send" size="xs" class="shrink-0" :loading="sendingPrs[prompt.prKey]" @click="sendPrompt(prompt)" />
      </div>
      <p v-if="prompt.looksLikeRestack" class="mt-1 pl-7 text-xs text-warning">
        This looks like a restack: the diff is the same size, so your fix may not be in yet.
      </p>
    </div>
  </div>
</template>
