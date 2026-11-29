---
name: list-pagination-review
description: Checklist for fixing or reviewing list functions that combine filtering and pagination.
---

# List and pagination review

Use this when a list function filters items and returns one page of them.

1. Read the specification (README) and note the order of operations it requires.
2. Validate paging input first: page and page size must be positive integers.
3. Apply every filter before paging. Combined filters use AND.
4. Count the total after filtering and before paging.
5. Page with one-based numbering: start = (page - 1) * limit.
6. Do not modify the input collection; return new arrays.
7. Check the edge cases: empty input, no matches, last partial page, page past the end.
