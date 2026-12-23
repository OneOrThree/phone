import type { CatalogItem } from './CustomizationShared';

export function eligible(item: CatalogItem) {
  return ['head', 'neck'].includes(item.category ?? '') && !!item.rarity && item.displayable && !item.retiredAt;
}

export function filterItems(items: CatalogItem[], picked: string[] | null,
  { search, slot, grade, status }: { search: string; slot: string; grade: string; status: string }) {
  const term = search.trim().toLowerCase();
  return items.filter(item =>
    [item.title, item.productId].some(value => value.toLowerCase().includes(term))
    && (!slot || item.category === slot)
    && (!grade || item.rarity === grade)
    && (!status || (status === 'in' && item.inPool) || (status === 'out' && !item.inPool)
      || (status === 'hidden' && (item.retiredAt || !item.displayable))
      || (status === 'changed' && picked && picked.includes(item.productId) !== item.inPool)));
}

export function editVisible(previous: string[], visible: CatalogItem[], include: boolean) {
  const next = new Set(previous);
  for (const item of visible) {
    if (!include) next.delete(item.productId);
    else if (eligible(item)) next.add(item.productId);
  }
  return [...next];
}
