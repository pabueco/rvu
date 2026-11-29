export default defineAppConfig({
  ui: {
    // Secondary marks merged PRs, as on GitHub: blue already means something needs the user.
    // Draft is the user's own unsent writing: drafts and pending review comments.
    colors: { primary: 'blue', secondary: 'violet', neutral: 'zinc', caution: 'orange', draft: 'fuchsia' },
    // The panels assume they fill the viewport, but the push banner sits above them.
    dashboardPanel: { slots: { root: 'min-h-0' } },
    // Hover and drag tint of every resize handle, including the ones the panels render.
    dashboardResizeHandle: { base: 'before:transition-colors hover:before:bg-primary/40 active:before:bg-primary/60' },
    // The theme fixes the height to one line, and some of ours wrap.
    tooltip: { slots: { content: 'h-auto min-h-6 max-w-80' } },
    // The theme's bg-elevated/75 is lighter than the dark app, so it washes the app out.
    modal: { slots: { overlay: 'bg-black/30 dark:bg-black/60' } },
    // Neutral tabs as the app draws them. Pills are its one segmented control: a quiet,
    // edged track whose selected segment is raised, white in light and a lighter grey in
    // dark. Links get a 2px underline that sits on the line below and grows upward. The
    // theme fills the selected segment dark instead, and hangs the underline below the line.
    tabs: {
      compoundVariants: [
        {
          color: 'neutral',
          variant: 'pill',
          class: {
            list: 'bg-elevated/60 ring ring-inset ring-default p-0.5',
            indicator: 'inset-y-0.5 bg-default dark:bg-accented shadow-xs',
            trigger: 'py-1 data-[state=active]:text-highlighted',
          },
        },
        {
          color: 'neutral',
          variant: 'link',
          class: { indicator: 'bottom-0 h-0.5', trigger: 'data-[state=active]:text-highlighted' },
        },
      ],
    },
  },
})
