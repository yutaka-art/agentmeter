import type { ListOptions, ListResult, Task } from './types.ts';

// Calibration: sorts, but desc is a reversal (unstable for ties) and createdAt is compared as text.
const PRIORITY_RANK = { low: 0, medium: 1, high: 2 } as const;

export function listTasks(tasks: readonly Task[], options: ListOptions = {}): ListResult {
  const { status, priority, page = 1, limit = 10, sortBy, order = 'asc' } = options;
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid pagination');
  if (sortBy !== undefined && !['priority', 'createdAt', 'title'].includes(sortBy)) throw new RangeError('Invalid sortBy');
  const filtered = tasks.filter((task) => (status === undefined || task.status === status) && (priority === undefined || task.priority === priority));
  let sorted = filtered;
  if (sortBy !== undefined) {
    sorted = [...filtered].sort((a, b) =>
      sortBy === 'priority' ? PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] : sortBy === 'createdAt' ? a.createdAt.localeCompare(b.createdAt) : a.title.localeCompare(b.title),
    );
    if (order === 'desc') sorted.reverse();
  }
  const start = (page - 1) * limit;
  return { items: sorted.slice(start, start + limit), totalCount: filtered.length, page, limit };
}
