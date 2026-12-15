export type Role = 'student' | 'teacher';
export type AccountRole = 'student' | 'admin';

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: AccountRole;
}

export interface DialogueLine {
  role: Role;
  en: string;
  ko: string;
  audioUrl?: string;
}

export interface Lesson {
  id: string;
  topic: string;
  unit: string;
  tile: number;
  lines: [DialogueLine, DialogueLine];
  prompts: [string[], string[]];
}

export interface Course {
  id: string;
  grade: string;
  title: string;
  subtitle: string;
  dayUnits?: string[];
  lessons: Lesson[];
  updatedAt?: string;
}

export interface CourseProgress {
  solved: {
    student: string[];
    teacher: string[];
  };
  tricky: {
    student: string[];
    teacher: string[];
  };
}

export interface UserProgress {
  slow: boolean;
  activeCourseId: string;
  courses: Record<string, CourseProgress>;
}

export interface StudentCourseSummary {
  studentDone: number;
  teacherDone: number;
  total: number;
}

export interface CourseInput {
  grade: string;
  title: string;
  subtitle: string;
  lessons: Array<{
    id?: string;
    topic: string;
    unit: string;
    tile?: number;
    lines: [DialogueLine, DialogueLine];
    prompts?: [string[], string[]];
  }>;
}
