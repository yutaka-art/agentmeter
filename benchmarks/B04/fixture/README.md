# TaskHub mini fixture

`src/tasks.mjs` exports `listTasks(tasks, options)`. The input array order is preserved and the input is never modified. Optional `status` and `priority` filters combine with AND. `page` is one-based (default 1), `limit` defaults to 2. Both must be positive integers, otherwise a `RangeError` is thrown. A page past the end returns no items. Output has `items`, `totalCount`, `page`, `limit`. `totalCount` is the count after filtering and before pagination. No external dependencies.

Run the tests: `node --test tests/tasks.test.mjs`.
