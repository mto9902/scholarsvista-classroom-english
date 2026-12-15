// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';

function createHttpClient(baseUrl: string) {
  let cookie = '';
  return async function req(pathname: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers || {});
    if (cookie) headers.set('Cookie', cookie);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(`${baseUrl}${pathname}`, { ...init, headers });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';')[0];
      cookie = pair.endsWith('=') ? '' : pair;
    }
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data, setCookie };
  };
}

describe('Node Express API — Auth, RBAC, Course CRUD & Progress Sync', () => {
  let server: http.Server;
  let baseUrl = '';
  let tmpFile = '';

  beforeAll(async () => {
    tmpFile = path.join(os.tmpdir(), `sv-api-test-${Date.now()}.json`);
    const store = new Store({ filePath: tmpFile });
    const app = createApp(store);
    server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (tmpFile && fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  it('serves health check and blocks unauthenticated access', async () => {
    const anon = createHttpClient(baseUrl);
    const health = await anon('/api/health');
    expect(health.status).toBe(200);
    expect(health.data.ok).toBe(true);
    expect(health.data.courses).toBe(1);

    expect((await anon('/api/auth/me')).data.user).toBeNull();
    expect((await anon('/api/courses')).status).toBe(401);
    expect((await anon('/api/progress')).status).toBe(401);
    expect((await anon('/api/courses', { method: 'POST', body: '{}' })).status).toBe(401);

    // Tampered session cookie rejected
    const badCookie = await fetch(`${baseUrl}/api/courses`, {
      headers: { Cookie: 'sv_session=eyJzdWIiOiJ1LWFkbWluLTEifQ.invalidSignature' }
    });
    expect(badCookie.status).toBe(401);
  });

  it('validates login credentials, rejects bad JSON, and enforces Student RBAC (403 on admin routes)', async () => {
    const student = createHttpClient(baseUrl);

    expect((await student('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: '' }) })).status).toBe(400);
    expect((await student('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'student', password: 'wrong' }) })).status).toBe(401);

    const badJson = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid'
    });
    expect(badJson.status).toBe(400);

    const login = await student('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'student', password: 'student123' })
    });
    expect(login.status).toBe(200);
    expect(login.data.user.role).toBe('student');
    expect(login.setCookie).toContain('HttpOnly');

    const coursesRes = await student('/api/courses');
    expect(coursesRes.status).toBe(200);
    expect(coursesRes.data.courses).toHaveLength(1);
    expect(coursesRes.data.courses[0].lessons).toHaveLength(50);
    expect(coursesRes.data.studentSummary).toBeUndefined();

    // Student cannot mutate courses (403 Forbidden)
    expect((await student('/api/courses', { method: 'POST', body: '{}' })).status).toBe(403);
    expect((await student('/api/courses/g6-classroom-english', { method: 'PUT', body: '{}' })).status).toBe(403);
    expect((await student('/api/courses/g6-classroom-english', { method: 'DELETE' })).status).toBe(403);

    // Student can save and reset own progress (sanitizing invalid lesson IDs)
    const saveProg = await student('/api/progress/g6-classroom-english', {
      method: 'PUT',
      body: JSON.stringify({
        solved: { student: ['g6-01', 'g6-02', 'fake-id'], teacher: [] },
        tricky: { student: ['g6-02'], teacher: [] },
        slow: true
      })
    });
    expect(saveProg.status).toBe(200);
    expect(saveProg.data.progress.courses['g6-classroom-english'].solved.student).toEqual(['g6-01', 'g6-02']);
    expect(saveProg.data.progress.slow).toBe(true);

    expect((await student('/api/progress/nonexistent', { method: 'PUT', body: '{}' })).status).toBe(404);
  });

  it('allows Admin full course CRUD, validates payloads, clears stale MP3 on text edit, and persists to disk', async () => {
    const admin = createHttpClient(baseUrl);
    const login = await admin('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'admin', password: 'admin123' })
    });
    expect(login.status).toBe(200);
    expect(login.data.user.role).toBe('admin');

    // Admin sees student summary alongside courses
    const list = await admin('/api/courses');
    expect(list.data.studentSummary['g6-classroom-english'].studentDone).toBe(2);

    // Rejects invalid course payloads
    expect((await admin('/api/courses', { method: 'POST', body: JSON.stringify({ grade: '', title: 'X', lessons: [] }) })).status).toBe(400);
    expect((await admin('/api/courses', {
      method: 'POST',
      body: JSON.stringify({
        grade: 'Grade 5',
        title: 'Test',
        lessons: [{ topic: 'Hi', unit: 'Warm-up', lines: [{ role: 'teacher', en: 'Hello', ko: '' }, { role: 'student', en: 'Hi', ko: '안녕' }] }]
      })
    })).status).toBe(400);

    // Creates a new course cleanly (auto-generating prompts when omitted)
    const created = await admin('/api/courses', {
      method: 'POST',
      body: JSON.stringify({
        grade: 'Grade 5',
        title: 'Classroom English',
        subtitle: '하루 5세트 · 초등 5학년',
        lessons: [
          {
            topic: 'Pencil check',
            unit: 'Warm-up',
            lines: [
              { role: 'teacher', en: 'Do you have your science notebook today?', ko: '오늘 과학 공책 가져왔나요?' },
              { role: 'student', en: 'Yes, I put it on my desk already.', ko: '네, 이미 책상 위에 올려뒀어요.' }
            ]
          }
        ]
      })
    });
    expect(created.status).toBe(201);
    const courseId = created.data.course.id;
    expect(courseId).toBe('grade-5-classroom-english');
    expect(created.data.course.lessons[0].prompts[0]).toHaveLength(3);
    expect(created.data.course.lessons[0].lines[0].en).toContain(created.data.course.lessons[0].prompts[0][0]);

    // Edit Grade 6 lesson #1: untouched line keeps studio MP3, edited line clears stale MP3 so TTS speaks new text
    const g6 = list.data.courses[0];
    const editedLessons = JSON.parse(JSON.stringify(g6.lessons));
    editedLessons[0].lines[1].en = 'I have been thinking about whether robots will help teachers.';
    const updatedG6 = await admin('/api/courses/g6-classroom-english', {
      method: 'PUT',
      body: JSON.stringify({
        grade: g6.grade,
        title: g6.title,
        subtitle: g6.subtitle,
        lessons: editedLessons
      })
    });
    expect(updatedG6.status).toBe(200);
    expect(updatedG6.data.course.lessons[0].lines[0].audioUrl).toBe('/assets/audio/01-0.mp3');
    expect(updatedG6.data.course.lessons[0].lines[1].audioUrl).toBeUndefined();

    // Verify cold restart persistence from disk
    const reloadedStore = new Store({ filePath: tmpFile });
    expect(reloadedStore.listCourses().map(c => c.id)).toContain(courseId);

    // Delete created course & handle 404 on repeat delete
    expect((await admin(`/api/courses/${courseId}`, { method: 'DELETE' })).status).toBe(200);
    expect((await admin(`/api/courses/${courseId}`, { method: 'DELETE' })).status).toBe(404);

    // Logout clears session
    await admin('/api/auth/logout', { method: 'POST' });
    expect((await admin('/api/auth/me')).data.user).toBeNull();
  });
});
