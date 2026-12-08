import { userEvent, within } from 'storybook/test'

/** Opens the starting point picker, as picking a starting point does. */
export async function openStartingPointMenu({ canvasElement }: { canvasElement: HTMLElement }) {
  await userEvent.click(within(canvasElement).getByLabelText('Starting point'))
}
