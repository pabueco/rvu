/** The nearest element from `element` up that scrolls vertically, climbing out of shadow roots. */
export function scrollingPane(element: Element): Element | null {
  for (let node: Element | null = element; node; node = parentInFlatTree(node)) {
    const { overflowY } = getComputedStyle(node)

    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }

  return null
}

function parentInFlatTree(element: Element): Element | null {
  if (element.parentElement) return element.parentElement

  const root = element.getRootNode()

  return root instanceof ShadowRoot ? root.host : null
}
