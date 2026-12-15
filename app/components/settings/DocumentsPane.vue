<script setup lang="ts">
const { documentReading, setDocumentReading } = usePreferences()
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
</template>
