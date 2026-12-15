import type {
  Course,
  CourseInput,
  CourseProgress,
  StudentCourseSummary,
  User,
  UserProgress
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {})
    },
    ...init
  });
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  if (!res.ok) {
    throw new ApiError(res.status, typeof body.error === 'string' ? body.error : `Request failed (${res.status})`);
  }
  return body as T;
}

export const api = {
  me: () => request<{ user: User | null }>('/api/auth/me'),

  login: (username: string, password: string) =>
    request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    }),

  logout: () =>
    request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  listCourses: () =>
    request<{ courses: Course[]; studentSummary?: Record<string, StudentCourseSummary> }>('/api/courses'),

  createCourse: (payload: CourseInput) =>
    request<{ course: Course }>('/api/courses', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  updateCourse: (id: string, payload: CourseInput) =>
    request<{ course: Course }>(`/api/courses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),

  deleteCourse: (id: string) =>
    request<{ deleted: string }>(`/api/courses/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  restoreGrade6: () =>
    request<{ course: Course }>('/api/courses/restore-g6', { method: 'POST' }),

  getProgress: () => request<{ progress: UserProgress }>('/api/progress'),

  saveCourseProgress: (
    courseId: string,
    patch: Partial<CourseProgress> & { slow?: boolean; activeCourseId?: string }
  ) =>
    request<{ progress: UserProgress }>(`/api/progress/${encodeURIComponent(courseId)}`, {
      method: 'PUT',
      body: JSON.stringify(patch)
    }),

  savePreferences: (patch: { slow?: boolean; activeCourseId?: string }) =>
    request<{ progress: UserProgress }>('/api/progress/preferences', {
      method: 'PUT',
      body: JSON.stringify(patch)
    }),

  resetProgress: (courseId?: string) =>
    request<{ progress: UserProgress }>(
      courseId ? `/api/progress?courseId=${encodeURIComponent(courseId)}` : '/api/progress',
      { method: 'DELETE' }
    )
};
