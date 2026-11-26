# TaskHub task service (TypeScript)

`src/task-service.ts` exports `listTasks(tasks, options)`; types live in `src/types.ts`.

Current behaviour: optional `status` and `priority` filters (combined with AND), then one-based
pagination (`page` default 1, `limit` default 10, both positive integers, otherwise `RangeError`).
`totalCount` is the number of tasks after filtering and before pagination. The input array is never
modified. Files run directly with Node.js type stripping, so use only erasable TypeScript syntax
(no `enum`, no `namespace`, no parameter properties) and keep the `.ts` import extensions.

Run public tests: `node --test tests/public.test.ts`.
