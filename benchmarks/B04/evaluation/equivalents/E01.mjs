/** Return filtered and paginated tasks; page is one-based. */
export function listTasks(tasks, options = {}) {
  const { status, priority } = options;
  const page = options.page === undefined ? 1 : options.page;
  const limit = options.limit === undefined ? 2 : options.limit;
  const valid = (n) => Number.isInteger(n) && n >= 1;
  if (!valid(page) || !valid(limit)) throw new RangeError('Invalid pagination');
  const matching = [];
  for (const task of tasks) {
    if (status && task.status !== status) continue;
    if (priority && task.priority !== priority) continue;
    matching.push(task);
  }
  const items = [];
  for (let i = (page - 1) * limit; i < Math.min(matching.length, page * limit); i += 1) items.push(matching[i]);
  return { items, totalCount: matching.length, page, limit };
}
