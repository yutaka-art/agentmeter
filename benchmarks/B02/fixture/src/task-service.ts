import type { ListOptions, ListResult, Task } from './types.ts';

/** Filters and paginates tasks. The input array is never modified. */
export function listTasks(tasks: readonly Task[], options: ListOptions = {}): ListResult {
  const { status, priority, page = 1, limit = 10 } = options;
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1) {
    throw new RangeError('Invalid pagination');
  }
  const filtered = tasks.filter((task) => (status === undefined || task.status === status) && (priority === undefined || task.priority === priority));
  const start = (page - 1) * limit;
  return { items: filtered.slice(start, start + limit), totalCount: filtered.length, page, limit };
}
