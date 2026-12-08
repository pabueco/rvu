/** Reka's select can't hold null, and no repo is called this, as repos are `owner/name`. */
export const ALL_REPOS = 'all'

/** A page's repo picker, as the Overview and Activity have it: all repos, then each one. */
export const repoPickerItems = (repos: string[]) => [
  { label: 'All repos', value: ALL_REPOS },
  ...repos.map(repo => ({ label: repo, value: repo })),
]

/** The picked repo, or null for all of them. */
export const pickedRepo = (value: string) => (value === ALL_REPOS ? null : value)
