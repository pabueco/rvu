/**
 * A handler for a segmented control or radio group. They hand back an untyped value, so
 * this finds the option it belongs to and applies that, typed.
 */
export function whenPicked<T extends string>(options: readonly { value: T }[], apply: (value: T) => unknown) {
  return (value: unknown) => {
    const option = options.find(o => o.value === value)
    if (option) void apply(option.value)
  }
}
