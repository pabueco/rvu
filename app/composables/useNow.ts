/** The time, ticking while the component is mounted: every second for clocks that count up, slower for "5m ago". */
export function useNow(intervalMs = 1000) {
  const now = ref(Date.now())
  let timer: ReturnType<typeof setInterval>
  onMounted(() => {
    timer = setInterval(() => {
      now.value = Date.now()
    }, intervalMs)
  })
  onUnmounted(() => clearInterval(timer))
  return now
}
