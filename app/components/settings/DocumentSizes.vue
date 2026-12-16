<script setup lang="ts">
import { CONTENT_MAX_WIDTH, CONTENT_TEXT_SIZE, LINE_SPACING } from '~/lib/displaySize'
import { shownReading } from '~/lib/documentReading'

// The sizes documents read at, for the reader's Aa menu and Settings alike. Text size and width
// follow the threads' until they're set here, and "Use that" goes back to following them, or for
// line spacing back to its default.
const { documentReading, setDocumentReading, contentTextSize, contentMaxWidth } = usePreferences()

const shown = computed(() =>
  shownReading(documentReading.value, {
    contentTextSize: contentTextSize.value,
    contentMaxWidth: contentMaxWidth.value,
  }),
)
</script>

<template>
  <SettingsRow label="Text size">
    <template #description>
      <span v-if="documentReading.textSize === null">Same as threads</span>
      <template v-else>
        <span>Thread text is {{ contentTextSize }}</span>
        <span> · </span>
        <UButton
          label="Use that"
          variant="link"
          color="neutral"
          class="p-0 underline"
          @click="setDocumentReading({ textSize: null })"
        />
      </template>
    </template>
    <template #default="{ id }">
      <SettingsSizeInput
        :id="id"
        :model-value="shown.textSize"
        :range="CONTENT_TEXT_SIZE"
        unit="px"
        no-reset
        @update:model-value="setDocumentReading({ textSize: $event })"
      />
    </template>
  </SettingsRow>

  <SettingsRow label="Line spacing">
    <template #description>
      <span v-if="documentReading.lineSpacing === LINE_SPACING.default">Times the text size</span>
      <template v-else>
        <span>Default is {{ LINE_SPACING.default }}</span>
        <span> · </span>
        <UButton
          label="Use that"
          variant="link"
          color="neutral"
          class="p-0 underline"
          @click="setDocumentReading({ lineSpacing: LINE_SPACING.default })"
        />
      </template>
    </template>
    <template #default="{ id }">
      <SettingsSizeInput
        :id="id"
        :model-value="documentReading.lineSpacing"
        :range="LINE_SPACING"
        unit=""
        no-reset
        @update:model-value="setDocumentReading({ lineSpacing: $event })"
      />
    </template>
  </SettingsRow>

  <SettingsRow label="Max width">
    <template #description>
      <span v-if="documentReading.maxWidth === null">Same as threads</span>
      <template v-else>
        <span>Thread width is {{ contentMaxWidth }}</span>
        <span> · </span>
        <UButton
          label="Use that"
          variant="link"
          color="neutral"
          class="p-0 underline"
          @click="setDocumentReading({ maxWidth: null })"
        />
      </template>
    </template>
    <template #default="{ id }">
      <SettingsSizeInput
        :id="id"
        :model-value="shown.maxWidth"
        :range="CONTENT_MAX_WIDTH"
        unit="px"
        no-reset
        @update:model-value="setDocumentReading({ maxWidth: $event })"
      />
    </template>
  </SettingsRow>
</template>
