<script setup lang="ts">
import type { ReplyPlacement } from '~/composables/usePreferences'
import { findShortcut } from '~/shortcuts'

const { replyPlacement, setReplyPlacement, splitPreview, setSplitPreview } = useWorkspace()
const { autoSend, setAutoSend } = useDrafts()

const placementOptions: { label: string; value: ReplyPlacement }[] = [
  { label: 'Below the thread', value: 'bottom' },
  { label: 'Beside the thread', value: 'right' },
]

const placementKeys = findShortcut('toggleReplyPlacement').keys
const previewKeys = findShortcut('toggleSplitPreview').keys
</script>

<template>
  <SettingsSection label="Reply section">
    <SettingsRow stacked>
      <SettingsPictureChoice
        :model-value="replyPlacement"
        :items="placementOptions"
        :columns="2"
        aria-label="Reply section"
        @update:model-value="setReplyPlacement"
      >
        <template #picture="{ item }">
          <!-- A sketch of the thread pane: below puts the preview beside the editor, beside puts it under. -->
          <span
            class="grid h-16 gap-1 rounded border border-default bg-muted p-1.5 text-[0.625rem] text-muted"
            :class="item.value === 'bottom' ? 'grid-rows-[1fr_1.5rem]' : 'grid-cols-[1.3fr_1fr]'"
            aria-hidden="true"
          >
            <span class="grid place-items-center rounded-sm border border-default bg-default">thread</span>
            <span class="grid gap-1" :class="item.value === 'bottom' ? 'grid-cols-2' : 'grid-rows-[1.4fr_1fr]'">
              <span class="grid place-items-center rounded-sm bg-primary/15 text-primary">reply</span>
              <span class="grid place-items-center rounded-sm bg-elevated">preview</span>
            </span>
          </span>
        </template>
      </SettingsPictureChoice>
      <p class="flex items-center gap-1.5 text-sm text-muted">
        Switch any time with <ShortcutKeys :keys="placementKeys" size="sm" />
      </p>
    </SettingsRow>

    <SettingsRow
      v-slot="{ id }"
      label="Show the preview next to the editor"
      description="You can still switch to just the editor or just the preview."
    >
      <ShortcutKeys :keys="previewKeys" size="sm" class="shrink-0" />
      <USwitch :id="id" :model-value="splitPreview" @update:model-value="setSplitPreview" />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Drafts">
    <SettingsRow
      v-slot="{ id }"
      label="Send queued drafts after a push"
      description="Drafts queued for your next push go out on their own. Pushes that look like a restack still ask first."
    >
      <USwitch :id="id" :model-value="autoSend" @update:model-value="setAutoSend" />
    </SettingsRow>
  </SettingsSection>
</template>
