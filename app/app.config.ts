export default defineAppConfig({
  ui: {
    colors: { primary: 'blue', neutral: 'zinc', caution: 'orange' },
    // The panels assume they fill the viewport, but the push banner sits above them.
    dashboardPanel: { slots: { root: 'min-h-0' } },
  },
})
