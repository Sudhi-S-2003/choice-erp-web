/** A box inside the menu's scroll area: its top from the start of the list, and its height (px). */
export interface Span {
  top: number;
  height: number;
}

/**
 * Where the desktop menu scrolls to show the open page's item. An item already in view leaves the menu exactly where it is, so
 * the item just clicked stays under the pointer. One out of view (the desk switcher, Go To, a link from an e-mail) comes with its
 * group's heading at the top, or in the middle when the group is too long to show both.
 */
export function revealItem(item: Span, groupTop: number, view: { scrollTop: number; height: number }): number {
  const bottom = item.top + item.height;
  if (item.top >= view.scrollTop && bottom <= view.scrollTop + view.height) return view.scrollTop;
  if (bottom - groupTop <= view.height) return groupTop;
  return Math.max(0, item.top - (view.height - item.height) / 2);
}
