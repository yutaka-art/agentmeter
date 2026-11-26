import type { ListOptions, ListResult, Task } from './types.ts';

const PRIORITY_RANK = { low: 0, medium: 1, high: 2 } as const;
const SORT_KEYS = ['priority', 'createdAt', 'title'] as const;
const ORDERS = ['asc', 'desc'] as const;

function compare(a: Task, b: Task, sortBy: (typeof SORT_KEYS)[number]): number {
  if (sortBy === 'priority') return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (sortBy === 'createdAt') return Date.parse(a.createdAt) - Date.parse(b.createdAt);
  return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
}

/** Filters, sorts (stable) and paginates tasks. The input array is never modified. */
export function listTasks(tasks: readonly Task[], options: ListOptions = {}): ListResult {
  const { status, priority, page = 1, limit = 10, sortBy, order = 'asc' } = options;
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1) {
    throw new RangeError('Invalid pagination');
  }
  if (sortBy !== undefined && !(SORT_KEYS as readonly string[]).includes(sortBy)) throw new RangeError('Invalid sortBy');
  if (!(ORDERS as readonly string[]).includes(order)) throw new RangeError('Invalid order');
  const filtered = tasks.filter((task) => (status === undefined || task.status === status) && (priority === undefined || task.priority === priority));
  const sorted = sortBy === undefined ? filtered : [...filtered].sort((a, b) => (order === 'asc' ? 1 : -1) * compare(a, b, sortBy));
  const start = (page - 1) * limit;
  return { items: sorted.slice(start, start + limit), totalCount: filtered.length, page, limit };
}
