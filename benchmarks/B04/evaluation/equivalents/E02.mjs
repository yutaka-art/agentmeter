const matches = (value, wanted) => !wanted || value === wanted;

/** Return filtered and paginated tasks; page is one-based. */
export function listTasks(tasks, { status, priority, page = 1, limit = 2 } = {}) {
  for (const n of [page, limit]) {
    if (!Number.isInteger(n) || n <= 0) throw new RangeError('Invalid pagination');
  }
  const byStatus = tasks.filter((t) => matches(t.status, status));
  const filtered = byStatus.filter((t) => matches(t.priority, priority));
  const offset = limit * (page - 1);
  return { page, limit, totalCount: filtered.length, items: filtered.slice(offset, offset + limit) };
}
