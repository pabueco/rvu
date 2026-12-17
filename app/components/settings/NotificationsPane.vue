<script setup lang="ts">
import type { NotificationSettings } from '@core/domain/notifications'
import { openNotificationSettings } from '~/platform/tauri'

const { sendTest } = useNotifications()
const { notificationSettings, setNotificationSettings } = usePreferences()

const runOptions: { label: string; value: NotificationSettings['runs'] }[] = [
  { label: 'Always', value: 'always' },
  { label: 'If it fails', value: 'failures' },
  { label: 'Never', value: 'never' },
]
</script>

<template>
  <SettingsSection>
    <!-- macOS doesn't tell the app whether its notifications show, so this lets you look. -->
    <SettingsRow
      label="Test notification"
      description="If nothing appears, rvu is probably turned off in System Settings."
    >
      <UButton label="Open System Settings" variant="ghost" color="neutral" @click="openNotificationSettings" />
      <UButton label="Send a test" variant="soft" color="neutral" @click="sendTest" />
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
        :model-value="notificationSettings.threads"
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
        :model-value="notificationSettings.reviewRequests"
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
        :model-value="notificationSettings.approvals"
        @update:model-value="setNotificationSettings({ approvals: $event })"
      />
    </SettingsRow>

    <SettingsRow
      label="An action finishes"
      description="Also when an agent needs you or finishes its turn. Runs that are on screen stay quiet."
    >
      <SegmentedControl
        :model-value="notificationSettings.runs"
        :items="runOptions"
        aria-label="Notify when an action finishes"
        @update:model-value="setNotificationSettings({ runs: $event })"
      />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Dock">
    <SettingsRow v-slot="{ id }" label="Show the inbox count on the Dock icon">
      <USwitch
        :id="id"
        :model-value="notificationSettings.dockBadge"
        @update:model-value="setNotificationSettings({ dockBadge: $event })"
      />
    </SettingsRow>
  </SettingsSection>
</template>
