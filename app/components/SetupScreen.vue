<script setup lang="ts">
import type { GhStatus } from '~/platform/tauri'

defineProps<{ status: GhStatus, checking: boolean }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <main class="h-full flex items-center justify-center p-8">
    <div class="w-full max-w-md space-y-5">
      <div class="space-y-1">
        <h1 class="text-lg font-semibold">
          {{ status.installed ? 'Log in to GitHub' : 'Install the GitHub CLI' }}
        </h1>
        <p class="text-sm text-muted">
          CodeComms has no login of its own. It uses your <code>gh</code> session.
        </p>
      </div>

      <div class="rounded-md border border-default p-3 space-y-2 select-text">
        <template v-if="!status.installed">
          <p class="text-sm">
            <code>gh</code> wasn't found. Install it, then log in:
          </p>
          <pre class="text-sm font-mono">brew install gh
gh auth login</pre>
        </template>
        <template v-else>
          <p class="text-sm">
            <code>gh</code> is installed but not logged in. Run:
          </p>
          <pre class="text-sm font-mono">gh auth login</pre>
          <p v-if="status.message" class="text-xs text-muted whitespace-pre-wrap">
            {{ status.message }}
          </p>
        </template>
      </div>

      <UButton
        label="Check again"
        icon="i-lucide-refresh-cw"
        :loading="checking"
        @click="$emit('retry')"
      />
    </div>
  </main>
</template>
