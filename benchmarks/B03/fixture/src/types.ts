export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface Task {
  id: number;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  createdAt: string;
  updatedAt: string;
}

export interface TaskFilter {
  status?: TaskStatus;
  priority?: TaskPriority;
  /** Case-insensitive substring of the title. */
  search?: string;
}

export interface ListOptions extends TaskFilter {
  /** One-based page number (default 1). */
  page?: number;
  /** Page size (default 10). */
  limit?: number;
}

export interface ListResult {
  items: Task[];
  totalCount: number;
  page: number;
  limit: number;
}
