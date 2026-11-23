<script setup lang="ts">
import type { NotificationSettings } from '@core/domain/notifications'
import { openNotificationSettings } from '~/platform/tauri'
import { whenPicked } from './options'

const { settings, setNotificationSettings, sendTest } = useNotifications()

const runOptions: { label: string; value: NotificationSettings['runs'] }[] = [
  { label: 'Always', value: 'always' },
  { label: 'If it fails', value: 'failures' },
  { label: 'Never', value: 'never' },
]
const pickRuns = whenPicked(runOptions, runs => setNotificationSettings({ runs }))
</script>

<template>
  <SettingsSection>
    <!-- macOS doesn't tell the app whether its notifications show, so this lets you look. -->
    <SettingsRow
      label="Test notification"
      description="If nothing appears, CodeComms is probably turned off in System Settings."
    >
      <UButton
        label="Open System Settings"
        size="sm"
        variant="ghost"
        color="neutral"
        @click="openNotificationSettings"
      />
      <UButton label="Send a test" size="sm" variant="soft" color="neutral" @click="sendTest" />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Notify me when">
    <SettingsRow
      v-slot="{ id }"
      label="A thread needs you"
      description="A new reply where it’s your turn. More than three at once become one summary."
    >
      <USwitch
        :id="id"
        :model-value="settings.threads"
        @update:model-value="setNotificationSettings({ threads: $event })"
      />
    </SettingsRow>
    <SettingsRow
      v-slot="{ id }"
      label="Someone asks for your review"
      description="Also when they ask again after you’ve reviewed."
    >
      <USwitch
        :id="id"
        :model-value="settings.reviewRequests"
        @update:model-value="setNotificationSettings({ reviewRequests: $event })"
      />
    </SettingsRow>
    <SettingsRow
      v-slot="{ id }"
      label="Your PR is approved"
      description="When it’s ready to merge, or approved but held up by failing checks or conflicts."
    >
      <USwitch
        :id="id"
        :model-value="settings.approvals"
        @update:model-value="setNotificationSettings({ approvals: $event })"
      />
    </SettingsRow>
    <SettingsRow label="An action finishes" description="Runs that are on screen when they end stay quiet.">
      <UTabs
        :model-value="settings.runs"
        :items="runOptions"
        :content="false"
        variant="pill"
        color="neutral"
        :ui="{ list: 'w-auto' }"
        aria-label="Notify when an action finishes"
        @update:model-value="pickRuns"
      />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Dock">
    <SettingsRow v-slot="{ id }" label="Show the inbox count on the Dock icon">
      <USwitch
        :id="id"
        :model-value="settings.dockBadge"
        @update:model-value="setNotificationSettings({ dockBadge: $event })"
      />
    </SettingsRow>
  </SettingsSection>
</template>
