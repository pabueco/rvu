export default defineAppConfig({
  ui: {
    // Secondary marks merged PRs, as on GitHub: blue already means something needs the user.
    colors: { primary: 'blue', secondary: 'violet', neutral: 'zinc', caution: 'orange' },
    // The panels assume they fill the viewport, but the push banner sits above them.
    dashboardPanel: { slots: { root: 'min-h-0' } },
    // The theme fixes the height to one line, and some of ours wrap.
    tooltip: { slots: { content: 'h-auto min-h-6 max-w-80' } },
    // Neutral tabs as the app draws them: a raised white segment on a grey track, and
    // a 2px underline. The theme fills the selected segment dark instead.
    tabs: {
      compoundVariants: [
        { color: 'neutral', variant: 'pill', class: { indicator: 'bg-default shadow-xs', trigger: 'data-[state=active]:text-highlighted' } },
        { color: 'neutral', variant: 'link', class: { indicator: 'h-0.5', trigger: 'data-[state=active]:text-highlighted' } },
      ],
    },
  },
})
