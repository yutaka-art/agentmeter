export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface Task {
  id: number;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** ISO 8601 date-time; may carry any UTC offset. */
  createdAt: string;
  updatedAt: string;
}

export interface ListOptions {
  status?: TaskStatus;
  priority?: TaskPriority;
  /** One-based page number (default 1). */
  page?: number;
  /** Page size (default 10). */
  limit?: number;
  sortBy?: 'priority' | 'createdAt' | 'title';
  /** Default 'asc'. */
  order?: 'asc' | 'desc';
}

export interface ListResult {
  items: Task[];
  /** Number of tasks after filtering, before pagination. */
  totalCount: number;
  page: number;
  limit: number;
}
