// Mutant M04: pagination applied before filtering
/** Return filtered and paginated tasks; page is one-based. */
export function listTasks(tasks, {status, priority, page=1, limit=2} = {}) {
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid pagination');
  const filtered = tasks.filter(task => (!status || task.status === status) && (!priority || task.priority === priority));
  const start = (page-1)*limit;
  return {items: tasks.slice(start,start+limit).filter(task => filtered.includes(task)), totalCount: filtered.length, page, limit};
}
