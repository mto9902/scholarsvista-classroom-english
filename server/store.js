import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './auth.js';
import { G6_COURSE } from './data/g6Seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = process.env.VERCEL
  ? '/tmp/scholarsvista-store-v2.json'
  : path.join(__dirname, 'data', 'store.json');

const FALLBACK_DISTRACTORS = [
  'ask another question',
  'check the textbook',
  'try that again',
  'share another idea',
  'write down the answer',
  'listen one more time'
];

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function slugify(str) {
  const base = String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return base || 'course';
}

function autoPickMask(sentence) {
  const words = String(sentence || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2) return words.join(' ').replace(/[.,?!]+$/, '');
  const span = words.slice(-Math.min(3, Math.max(2, Math.floor(words.length / 2)))).join(' ');
  return span.replace(/[.,?!]+$/, '');
}

function buildPromptsForLine(en, rawTriple) {
  const cleanEn = String(en || '').trim();
  const triple = Array.isArray(rawTriple) ? rawTriple.map(s => String(s || '').trim()) : [];
  let correct = triple[0] && cleanEn.includes(triple[0]) ? triple[0] : autoPickMask(cleanEn);
  if (!correct || !cleanEn.includes(correct)) {
    correct = cleanEn.split(/\s+/)[0] || cleanEn;
  }
  const seen = new Set([correct.toLowerCase()]);
  const out = [correct];
  for (const candidate of [...triple.slice(1), ...FALLBACK_DISTRACTORS]) {
    if (out.length >= 3) break;
    if (!candidate) continue;
    const low = candidate.toLowerCase();
    if (seen.has(low) || cleanEn.toLowerCase().includes(low)) continue;
    seen.add(low);
    out.push(candidate);
  }
  let n = 1;
  while (out.length < 3) {
    out.push(`option ${n++}`);
  }
  return out;
}

export function validateAndNormalizeCourse(payload, existingCourse = null) {
  const grade = String(payload?.grade || '').trim();
  const title = String(payload?.title || '').trim();
  const subtitle = String(payload?.subtitle || '하루 5세트 · 10일 학습표').trim();

  if (!grade || grade.length > 40) {
    return { error: 'Grade is required (max 40 characters).' };
  }
  if (!title || title.length > 60) {
    return { error: 'Course title is required (max 60 characters).' };
  }
  if (!Array.isArray(payload?.lessons) || payload.lessons.length === 0) {
    return { error: 'A course must contain at least 1 dialogue.' };
  }
  if (payload.lessons.length > 100) {
    return { error: 'A course can contain at most 100 dialogues.' };
  }

  const existingById = new Map((existingCourse?.lessons || []).map(l => [l.id, l]));
  const usedIds = new Set();
  const normalizedLessons = [];

  for (let i = 0; i < payload.lessons.length; i++) {
    const raw = payload.lessons[i];
    const topic = String(raw?.topic || '').trim();
    const unit = String(raw?.unit || 'Practice').trim() || 'Practice';
    if (!topic) return { error: `Dialogue #${i + 1} needs a topic name.` };
    if (!Array.isArray(raw?.lines) || raw.lines.length !== 2) {
      return { error: `Dialogue #${i + 1} ("${topic}") must have exactly 2 speaker lines.` };
    }
    const r0 = raw.lines[0]?.role;
    const r1 = raw.lines[1]?.role;
    if (!((r0 === 'teacher' && r1 === 'student') || (r0 === 'student' && r1 === 'teacher'))) {
      return { error: `Dialogue #${i + 1} ("${topic}") must pair one Teacher and one Student line.` };
    }

    let id = String(raw?.id || '').trim();
    if (!id || usedIds.has(id)) {
      id = `l-${crypto.randomBytes(4).toString('hex')}`;
    }
    usedIds.add(id);

    const prevLesson = existingById.get(id);
    const lines = [];
    const prompts = [];

    for (let n = 0; n < 2; n++) {
      const en = String(raw.lines[n]?.en || '').trim();
      const ko = String(raw.lines[n]?.ko || '').trim();
      if (!en) return { error: `Dialogue #${i + 1} ("${topic}") is missing English text.` };
      if (!ko) return { error: `Dialogue #${i + 1} ("${topic}") is missing Korean translation.` };

      // Preserve studio MP3 ONLY if the English text and role are unchanged; otherwise fall back to clean TTS.
      const prevLine = prevLesson?.lines?.[n];
      let audioUrl = '';
      if (raw.lines[n]?.audioUrl && (!prevLine || (prevLine.en === en && prevLine.role === raw.lines[n].role))) {
        audioUrl = String(raw.lines[n].audioUrl);
      } else if (prevLine?.audioUrl && prevLine.en === en && prevLine.role === raw.lines[n].role) {
        audioUrl = prevLine.audioUrl;
      }

      lines.push({
        role: raw.lines[n].role,
        en,
        ko,
        ...(audioUrl ? { audioUrl } : {})
      });
      prompts.push(buildPromptsForLine(en, raw.prompts?.[n]));
    }

    const tileNum = Number.isInteger(raw?.tile) && raw.tile >= 1 && raw.tile <= 50
      ? raw.tile
      : ((i % 50) + 1);

    normalizedLessons.push({
      id,
      topic,
      unit,
      tile: tileNum,
      lines,
      prompts
    });
  }

  return {
    course: {
      id: existingCourse?.id || '',
      grade,
      title,
      subtitle,
      lessons: normalizedLessons
    }
  };
}

function createInitialData() {
  return {
    users: [
      {
        id: 'u-student-1',
        username: 'student',
        displayName: 'Minjun (G6)',
        role: 'student',
        passwordHash: hashPassword('student123', 'sv-student-salt-v2')
      },
      {
        id: 'u-admin-1',
        username: 'admin',
        displayName: 'Mr. Park',
        role: 'admin',
        passwordHash: hashPassword('admin123', 'sv-admin-salt-v2')
      }
    ],
    courses: [clone(G6_COURSE)],
    progress: {}
  };
}

export class Store {
  constructor({ filePath = DEFAULT_DB_PATH, memoryOnly = false } = {}) {
    this.filePath = filePath;
    this.memoryOnly = memoryOnly;
    this.data = this.load();
  }

  load() {
    if (!this.memoryOnly && this.filePath && fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.courses)) {
          return parsed;
        }
      } catch {
        // Corrupt file falls back cleanly to seed
      }
    }
    const seed = createInitialData();
    this.persist(seed);
    return seed;
  }

  persist(nextData = this.data) {
    if (this.memoryOnly || !this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(nextData, null, 2));
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Ignore read-only disk errors gracefully
    }
  }

  findUserByUsername(username) {
    const clean = String(username || '').trim().toLowerCase();
    return this.data.users.find(u => u.username.toLowerCase() === clean) || null;
  }

  findUserById(id) {
    return this.data.users.find(u => u.id === id) || null;
  }

  publicUser(u) {
    if (!u) return null;
    return { id: u.id, username: u.username, displayName: u.displayName, role: u.role };
  }

  listCourses() {
    return clone(this.data.courses);
  }

  getCourse(id) {
    const found = this.data.courses.find(c => c.id === id);
    return found ? clone(found) : null;
  }

  createCourse(payload) {
    const res = validateAndNormalizeCourse(payload, null);
    if (res.error) return res;
    const base = slugify(`${res.course.grade}-${res.course.title}`);
    let id = base;
    let suffix = 2;
    while (this.data.courses.some(c => c.id === id)) {
      id = `${base}-${suffix++}`;
    }
    const created = {
      ...res.course,
      id,
      updatedAt: new Date().toISOString()
    };
    this.data.courses.push(created);
    this.persist();
    return { course: clone(created) };
  }

  updateCourse(id, payload) {
    const idx = this.data.courses.findIndex(c => c.id === id);
    if (idx === -1) return { notFound: true };
    const existing = this.data.courses[idx];
    const res = validateAndNormalizeCourse(payload, existing);
    if (res.error) return res;
    const updated = {
      ...res.course,
      id: existing.id,
      updatedAt: new Date().toISOString()
    };
    this.data.courses[idx] = updated;
    this.persist();
    return { course: clone(updated) };
  }

  deleteCourse(id) {
    const idx = this.data.courses.findIndex(c => c.id === id);
    if (idx === -1) return { notFound: true };
    this.data.courses.splice(idx, 1);
    for (const uid of Object.keys(this.data.progress)) {
      if (this.data.progress[uid]?.courses?.[id]) {
        delete this.data.progress[uid].courses[id];
      }
    }
    this.persist();
    return { deleted: id };
  }

  restoreGrade6() {
    const exists = this.data.courses.find(c => c.id === G6_COURSE.id);
    if (exists) return { course: clone(exists) };
    const restored = clone(G6_COURSE);
    this.data.courses.unshift(restored);
    this.persist();
    return { course: clone(restored) };
  }

  getProgress(userId) {
    const rec = this.data.progress[userId] || { slow: false, activeCourseId: '', courses: {} };
    return clone(rec);
  }

  saveCourseProgress(userId, courseId, patch) {
    if (!this.data.courses.some(c => c.id === courseId)) {
      return { notFound: true };
    }
    const course = this.data.courses.find(c => c.id === courseId);
    const validLessonIds = new Set(course.lessons.map(l => l.id));

    if (!this.data.progress[userId]) {
      this.data.progress[userId] = { slow: false, activeCourseId: courseId, courses: {} };
    }
    const userProg = this.data.progress[userId];
    if (typeof patch?.slow === 'boolean') userProg.slow = patch.slow;
    if (typeof patch?.activeCourseId === 'string') userProg.activeCourseId = patch.activeCourseId;

    const prevCourse = userProg.courses[courseId] || {
      solved: { student: [], teacher: [] },
      tricky: { student: [], teacher: [] }
    };

    const sanitize = arr =>
      Array.isArray(arr) ? [...new Set(arr.filter(id => typeof id === 'string' && validLessonIds.has(id)))] : [];

    userProg.courses[courseId] = {
      solved: {
        student: patch?.solved?.student ? sanitize(patch.solved.student) : prevCourse.solved.student,
        teacher: patch?.solved?.teacher ? sanitize(patch.solved.teacher) : prevCourse.solved.teacher
      },
      tricky: {
        student: patch?.tricky?.student ? sanitize(patch.tricky.student) : prevCourse.tricky.student,
        teacher: patch?.tricky?.teacher ? sanitize(patch.tricky.teacher) : prevCourse.tricky.teacher
      }
    };

    this.persist();
    return { progress: clone(userProg) };
  }

  savePreferences(userId, patch) {
    if (!this.data.progress[userId]) {
      this.data.progress[userId] = { slow: false, activeCourseId: '', courses: {} };
    }
    if (typeof patch?.slow === 'boolean') this.data.progress[userId].slow = patch.slow;
    if (typeof patch?.activeCourseId === 'string') this.data.progress[userId].activeCourseId = patch.activeCourseId;
    this.persist();
    return { progress: clone(this.data.progress[userId]) };
  }

  resetProgress(userId, courseId = '') {
    if (!this.data.progress[userId]) {
      this.data.progress[userId] = { slow: false, activeCourseId: '', courses: {} };
    }
    if (courseId) {
      delete this.data.progress[userId].courses[courseId];
    } else {
      this.data.progress[userId] = { slow: false, activeCourseId: '', courses: {} };
    }
    this.persist();
    return { progress: clone(this.data.progress[userId]) };
  }

  getStudentSummary() {
    const studentUser = this.data.users.find(u => u.role === 'student');
    if (!studentUser) return {};
    const prog = this.data.progress[studentUser.id]?.courses || {};
    const summary = {};
    for (const c of this.data.courses) {
      const validIds = new Set(c.lessons.map(l => l.id));
      const solvedS = (prog[c.id]?.solved?.student || []).filter(id => validIds.has(id)).length;
      const solvedT = (prog[c.id]?.solved?.teacher || []).filter(id => validIds.has(id)).length;
      summary[c.id] = { studentDone: solvedS, teacherDone: solvedT, total: c.lessons.length };
    }
    return summary;
  }
}
