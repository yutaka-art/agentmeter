// Mutant M09: input elements modified
/** Return filtered and paginated tasks; page is one-based. */
export function listTasks(tasks, {status, priority, page=1, limit=2} = {}) {
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid pagination');
  const filtered = tasks.filter(task => (!status || task.status === status) && (!priority || task.priority === priority));
  for (const task of tasks) task.listed = true;
  const start = (page-1)*limit;
  return {items: filtered.slice(start,start+limit), totalCount: filtered.length, page, limit};
}
