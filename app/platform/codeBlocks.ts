const COPY_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>'

/**
 * Adds a copy button next to each code block in rendered markdown. This works on
 * the DOM rather than the HTML, so sanitized HTML isn't parsed a second time. A
 * button inside the `<pre>` would scroll away with long lines, hence the wrapper.
 */
export function addCodeCopyButtons(root: Element) {
  for (const pre of root.querySelectorAll('pre')) {
    const wrapper = document.createElement('div')
    wrapper.className = 'code-block'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'code-copy'
    button.title = 'Copy code'
    button.setAttribute('aria-label', 'Copy code')
    button.innerHTML = COPY_ICON
    pre.replaceWith(wrapper)
    wrapper.append(pre, button)
  }
}

/** The code a copy button belongs to. GitHub's own copy of it only comes with some blocks. */
export function codeToCopy(button: Element): string | null {
  const code = button.closest('.code-block')?.querySelector('pre')?.textContent
  return code ? code.replace(/\n$/, '') : null
}

/** The inline code a click landed on. Code in a block has its own button, and links and summaries keep their click. */
export function inlineCodeToCopy(target: Element): string | null {
  const code = target.closest('code')
  return code && !code.closest('pre, a, summary') ? code.textContent : null
}
