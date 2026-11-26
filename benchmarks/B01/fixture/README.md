# TaskHub mini fixture

`src/tasks.mjs` exports `listTasks(tasks, options)`. The input array order is preserved. Optional status and priority filters combine with AND. `page` is one-based (default 1), `limit` defaults to 2. Both must be positive integers. Output has `items`, `totalCount`, `page`, `limit`. `totalCount` is the count before pagination, after filtering. No external dependencies.

Run public tests: `node --test tests/public.test.mjs`.
