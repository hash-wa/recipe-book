/** The library's search, filters and sort. Kept outside the page so they survive opening a recipe and coming back. */
export type SortBy = 'az' | 'quick' | 'handson' | 'bowls' | 'new';
export const SORTS: { id: SortBy; label: string }[] = [
  { id: 'az', label: 'Name, A to Z' },
  { id: 'quick', label: 'Quickest first' },
  { id: 'handson', label: 'Least hands-on first' },
  { id: 'bowls', label: 'Fewest bowls first' },
  { id: 'new', label: 'Newest first' }
];
const saved = localStorage.getItem('rb-sort');
export const filters = $state({
  q: '',
  fav: false,
  /** Ready within this many minutes (null: any) */
  time: null as number | null,
  /** At most this many minutes of hands-on work */
  handsOn: null as number | null,
  /** At most this many bowls */
  bowls: null as number | null,
  oven: 'any' as 'any' | 'yes' | 'no',
  tags: [] as string[],
  sort: (SORTS.some(s => s.id === saved) ? saved : 'az') as SortBy
});
/** How many of the panel's filters are set (for the Filters button's badge). */
export const panelCount = () => [filters.time, filters.handsOn, filters.bowls].filter(v => v !== null).length + (filters.oven !== 'any' ? 1 : 0);
export function clearPanel() { filters.time = null; filters.handsOn = null; filters.bowls = null; filters.oven = 'any'; }
export function clearFilters() { filters.q = ''; filters.fav = false; filters.tags = []; clearPanel(); }
export function setSort(s: SortBy) { filters.sort = s; localStorage.setItem('rb-sort', s); }
export const anyFilter = () => !!(filters.q.trim() || filters.fav || filters.tags.length || panelCount());
