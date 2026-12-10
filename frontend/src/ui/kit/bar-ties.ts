/** Whether every value is the same, one row included. */
export const ties = (items: readonly { value: number }[]) =>
  items.length > 0 && items.every((item) => item.value === items[0]?.value)
