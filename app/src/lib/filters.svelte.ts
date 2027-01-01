/** The library's search, filters and sort. Kept outside the page so they survive opening a recipe and coming back. */
export type SortBy = 'az' | 'quick' | 'bowls' | 'new';
const saved = localStorage.getItem('rb-sort');
export const filters = $state({
  q: '',
  fav: false,
  time: null as 30 | 60 | null,
  oneBowl: false,
  tags: [] as string[],
  sort: (['az', 'quick', 'bowls', 'new'].includes(saved ?? '') ? saved : 'az') as SortBy
});
export function clearFilters() {
  filters.q = ''; filters.fav = false; filters.time = null; filters.oneBowl = false; filters.tags = [];
}
export function setSort(s: SortBy) { filters.sort = s; localStorage.setItem('rb-sort', s); }
export const anyFilter = () => !!(filters.q.trim() || filters.fav || filters.time || filters.oneBowl || filters.tags.length);
