<script setup lang="ts">
import type { Actor } from '@core/domain/types'

/**
 * `card` is for inside a message card, where no line passes behind, so it needs no ring.
 * `row` is for table rows, whose hover and selection tints a ring would show against.
 */
const props = defineProps<{ actor: Actor | null; size?: 'small' | 'regular' | 'card' | 'row' }>()

const SIZES = {
  small: 'size-[18px] text-[9px] ring-[3px]',
  regular: 'size-6 text-[11px] ring-4',
  card: 'size-5 text-[10px]',
  row: 'size-[18px] text-[9px]',
}
const sizing = computed(() => SIZES[props.size ?? 'regular'])
const { showAvatars } = usePreferences()

const login = computed(() => props.actor?.login ?? 'ghost')
const bot = computed(() => props.actor?.kind === 'bot')

// A picture that doesn't load, such as on a host other than github.com, falls back to the initial.
const failed = ref(false)
watch(login, () => {
  failed.value = false
})

// An app's picture is on its bot account, whose login has the suffix that's stored without.
const src = computed(() => {
  if (!showAvatars.value || failed.value || !props.actor) return null
  const account = bot.value ? `${login.value}[bot]` : login.value
  return `https://avatars.githubusercontent.com/${encodeURIComponent(account)}?s=48`
})

/** The same person always gets the same color. */
const hue = computed(() => Array.from(login.value, c => c.charCodeAt(0)).reduce((h, code) => (h * 31 + code) % 360, 7))
</script>

<template>
  <!-- The ring cuts the thread's line where it passes behind. -->
  <span
    class="relative flex shrink-0 items-center justify-center overflow-hidden ring-(--ui-bg) select-none"
    :class="[sizing, bot ? 'rounded-md' : 'rounded-full']"
    :style="src ? undefined : { backgroundColor: `hsl(${hue} 40% 42%)` }"
    aria-hidden="true"
  >
    <img v-if="src" :src="src" alt="" class="size-full" loading="lazy" @error="failed = true" />
    <span v-else class="font-semibold text-white">{{ login[0]?.toUpperCase() }}</span>
  </span>
</template>
