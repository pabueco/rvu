<script setup lang="ts">
import type { CommentPlacement } from '~/lib/codeDisplay'

const { documentReading, setDocumentReading } = usePreferences()

const commentOptions: { label: string; value: CommentPlacement }[] = [
  { label: 'Auto', value: 'auto' },
  { label: 'Beside', value: 'beside' },
  { label: 'Inline', value: 'inline' },
]
</script>

<template>
  <SettingsSection label="Fonts">
    <SettingsDocumentFontRow
      label="Text"
      description="Paragraphs, lists and tables. Code keeps the font from Code."
      :model-value="documentReading.bodyFont"
      @update:model-value="setDocumentReading({ bodyFont: $event })"
    />
    <SettingsDocumentFontRow
      label="Headings"
      description="The title and the section headings."
      :model-value="documentReading.headingFont"
      @update:model-value="setDocumentReading({ headingFont: $event })"
    />
  </SettingsSection>

  <SettingsSection label="Size">
    <SettingsDocumentSizes />
  </SettingsSection>

  <SettingsSection label="Comments">
    <SettingsRow
      label="Place comments"
      description="Auto puts them beside the text when there’s room, and between the paragraphs when it’s narrow."
    >
      <SegmentedControl
        :model-value="documentReading.comments"
        :items="commentOptions"
        aria-label="Place comments"
        @update:model-value="setDocumentReading({ comments: $event })"
      />
    </SettingsRow>
  </SettingsSection>
</template>
