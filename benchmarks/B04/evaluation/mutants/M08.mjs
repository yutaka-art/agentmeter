// Mutant M08: page 0 accepted
/** Return filtered and paginated tasks; page is one-based. */
export function listTasks(tasks, {status, priority, page=1, limit=2} = {}) {
  if (!Number.isInteger(page) || page < 0 || !Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid pagination');
  const filtered = tasks.filter(task => (!status || task.status === status) && (!priority || task.priority === priority));
  const start = (page-1)*limit;
  return {items: filtered.slice(start,start+limit), totalCount: filtered.length, page, limit};
}
