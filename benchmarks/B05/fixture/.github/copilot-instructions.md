# TaskHub — instructions for coding agents

- Read `README.md` before changing anything under `src/`; it is the specification.
- `listTasks(tasks, options)` must work in this order: validate `page` / `limit` (positive integers,
  otherwise throw `RangeError`), filter by `status` and `priority` (AND, both optional), compute
  `totalCount` from the filtered list, then return the requested one-based page.
- Never mutate the input array; always return new arrays.
- Keep changes minimal and inside `src/`. Do not edit tests.
