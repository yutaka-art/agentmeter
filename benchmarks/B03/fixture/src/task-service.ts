import type { ListOptions, ListResult, Task, TaskFilter } from './types.ts';

/** Filters and paginates tasks. The input array is never modified. */
export function listTasks(tasks: readonly Task[], options: ListOptions = {}): ListResult {
  const { page = 1, limit = 10 } = options;
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1) {
    throw new RangeError('Invalid pagination');
  }
  const needle = options.search?.toLowerCase();
  const filtered = tasks.filter(
    (task) =>
      (options.status === undefined || task.status === options.status) &&
      (options.priority === undefined || task.priority === options.priority) &&
      (needle === undefined || task.title.toLowerCase().includes(needle)),
  );
  const start = (page - 1) * limit;
  return { items: filtered.slice(start, start + limit), totalCount: filtered.length, page, limit };
}

/** Counts tasks matching the filter. */
export function countTasks(tasks: readonly Task[], filter: TaskFilter = {}): number {
  const needle = filter.search?.toLowerCase();
  return tasks.filter(
    (task) =>
      (filter.status === undefined || task.status === filter.status) &&
      (filter.priority === undefined || task.priority === filter.priority) &&
      (needle === undefined || task.title.toLowerCase().includes(needle)),
  ).length;
}
