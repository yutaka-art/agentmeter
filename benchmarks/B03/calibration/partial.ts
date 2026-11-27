// Calibration: filterTasks extracted but countTasks still duplicates the predicate.
import type { ListOptions, ListResult, Task, TaskFilter } from './types.ts';

/** Returns the tasks matching every given criterion, in input order, as a new array. */
export function filterTasks(tasks: readonly Task[], filter: TaskFilter = {}): Task[] {
  const needle = filter.search?.toLowerCase();
  return tasks.filter(
    (task) =>
      (filter.status === undefined || task.status === filter.status) &&
      (filter.priority === undefined || task.priority === filter.priority) &&
      (needle === undefined || task.title.toLowerCase().includes(needle)),
  );
}

/** Filters and paginates tasks. The input array is never modified. */
export function listTasks(tasks: readonly Task[], options: ListOptions = {}): ListResult {
  const { page = 1, limit = 10 } = options;
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1) {
    throw new RangeError('Invalid pagination');
  }
  const filtered = filterTasks(tasks, options);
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
