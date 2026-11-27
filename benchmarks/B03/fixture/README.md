# TaskHub task service (TypeScript)

`src/task-service.ts` exports `listTasks(tasks, options)` (filter + one-based pagination, `limit`
default 10) and `countTasks(tasks, filter)`. Filters: `status`, `priority` and `search`
(case-insensitive substring of the title), combined with AND. The input array is never modified.
Files run with Node.js type stripping: use erasable TypeScript only and keep `.ts` import extensions.

Run public tests: `node --test tests/public.test.ts`.
