export default defineAppConfig({
  ui: {
    // Secondary marks merged PRs, as on GitHub: blue already means something needs the user.
    colors: { primary: 'blue', secondary: 'violet', neutral: 'zinc', caution: 'orange' },
    // The panels assume they fill the viewport, but the push banner sits above them.
    dashboardPanel: { slots: { root: 'min-h-0' } },
    // The theme fixes the height to one line, and some of ours wrap.
    tooltip: { slots: { content: 'h-auto min-h-6 max-w-80' } },
  },
})
