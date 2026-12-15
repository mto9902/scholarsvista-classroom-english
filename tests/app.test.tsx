import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { getNextStudyTarget } from '../src/components/HomeBoard';
import { Store } from '../server/store.js';
import { verifyPassword } from '../server/auth.js';
import { G6_COURSE } from '../server/data/g6Seed.js';

interface MockEnv {
  heard: string[];
  rates: number[];
  revoked: string[];
  copied: string[];
  stopped: () => number;
  holdAudio: (v: boolean) => void;
  finishClip: () => void;
  setShortTake: (v: boolean) => void;
  setStallOnStop: (v: boolean) => void;
  denyMic: (v: boolean) => void;
}

function installFullStackMocks(): MockEnv {
  const store = new Store({ memoryOnly: true });
  let currentUserId: string | null = null;
  const heard: string[] = [];
  const rates: number[] = [];
  const revoked: string[] = [];
  const copied: string[] = [];
  let stopped = 0;
  let blobId = 0;
  let holdAudio = false;
  let pendingEnd: (() => void) | null = null;
  let shortTake = false;
  let stallOnStop = false;
  let denyMic = false;
  let nowMs = 1000;

  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.removeAttribute('open');
  };
  Element.prototype.scrollIntoView = () => {};

  vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: () => `blob:take-${++blobId}`
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: (u: string) => revoked.push(u)
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (t: string) => { copied.push(t); } }
  });

  const stream = {
    getTracks: () => [{ stop: () => { stopped++; } }],
    getAudioTracks: () => [{ stop: () => { stopped++; } }]
  };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async () => {
        if (denyMic) throw new DOMException('Denied', 'NotAllowedError');
        return stream;
      }
    }
  });

  class MockAudio {
    _rate = 1;
    src = '';
    preload = 'auto';
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set playbackRate(v: number) { this._rate = v; }
    get playbackRate() { return this._rate; }
    load() {}
    pause() { pendingEnd = null; }
    removeAttribute() { this.src = ''; }
    play() {
      heard.push(this.src);
      rates.push(this._rate);
      const end = this.onended;
      if (holdAudio) {
        pendingEnd = () => { if (end && end === this.onended) end(); };
      } else {
        queueMicrotask(() => { if (end && end === this.onended) end(); });
      }
      return Promise.resolve();
    }
  }
  vi.stubGlobal('Audio', MockAudio);

  class MockMediaRecorder {
    state = 'inactive';
    mimeType = 'audio/webm';
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    static isTypeSupported() { return true; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      if (stallOnStop) return;
      nowMs += shortTake ? 120 : 2100;
      this.ondataavailable?.({ data: new Blob(['voice-bytes']) });
      queueMicrotask(() => this.onstop?.());
    }
  }
  vi.stubGlobal('MediaRecorder', MockMediaRecorder);

  // Route /api/* directly through the real Store business logic
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input.toString();
    if (rawUrl.startsWith('/assets/')) {
      return new Response(new Blob(['mp3-bytes']), { status: 200 });
    }
    const url = new URL(rawUrl, 'http://localhost');
    const method = (init?.method || 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

    const currentUser = currentUserId ? store.findUserById(currentUserId) : null;

    if (url.pathname === '/api/auth/me') {
      return json({ user: store.publicUser(currentUser) });
    }
    if (url.pathname === '/api/auth/login' && method === 'POST') {
      const u = store.findUserByUsername(body.username);
      if (!u || !verifyPassword(body.password, u.passwordHash)) {
        return json({ error: 'Incorrect username or password.' }, 401);
      }
      currentUserId = u.id;
      return json({ user: store.publicUser(u) });
    }
    if (url.pathname === '/api/auth/logout' && method === 'POST') {
      currentUserId = null;
      return json({ ok: true });
    }
    if (!currentUser) return json({ error: 'Please sign in first.' }, 401);

    if (url.pathname === '/api/courses' && method === 'GET') {
      const payload: Record<string, unknown> = { courses: store.listCourses() };
      if (currentUser.role === 'admin') payload.studentSummary = store.getStudentSummary();
      return json(payload);
    }
    if (url.pathname === '/api/courses' && method === 'POST') {
      if (currentUser.role !== 'admin') return json({ error: 'Admin access required.' }, 403);
      const res = store.createCourse(body);
      return res.error ? json({ error: res.error }, 400) : json({ course: res.course }, 201);
    }
    if (url.pathname === '/api/courses/restore-g6' && method === 'POST') {
      if (currentUser.role !== 'admin') return json({ error: 'Admin access required.' }, 403);
      return json(store.restoreGrade6());
    }
    if (url.pathname.startsWith('/api/courses/') && method === 'PUT') {
      if (currentUser.role !== 'admin') return json({ error: 'Admin access required.' }, 403);
      const id = decodeURIComponent(url.pathname.slice('/api/courses/'.length));
      const res = store.updateCourse(id, body);
      if (res.notFound) return json({ error: 'Course not found.' }, 404);
      return res.error ? json({ error: res.error }, 400) : json({ course: res.course });
    }
    if (url.pathname.startsWith('/api/courses/') && method === 'DELETE') {
      if (currentUser.role !== 'admin') return json({ error: 'Admin access required.' }, 403);
      const id = decodeURIComponent(url.pathname.slice('/api/courses/'.length));
      const res = store.deleteCourse(id);
      return res.notFound ? json({ error: 'Course not found.' }, 404) : json({ deleted: res.deleted });
    }
    if (url.pathname === '/api/progress' && method === 'GET') {
      return json({ progress: store.getProgress(currentUser.id) });
    }
    if (url.pathname === '/api/progress/preferences' && method === 'PUT') {
      return json(store.savePreferences(currentUser.id, body));
    }
    if (url.pathname.startsWith('/api/progress/') && method === 'PUT') {
      const cid = decodeURIComponent(url.pathname.slice('/api/progress/'.length));
      const res = store.saveCourseProgress(currentUser.id, cid, body);
      return res.notFound ? json({ error: 'Course not found.' }, 404) : json({ progress: res.progress });
    }
    if (url.pathname === '/api/progress' && method === 'DELETE') {
      const cid = url.searchParams.get('courseId') || '';
      return json(store.resetProgress(currentUser.id, cid));
    }
    return json({ error: 'Not found' }, 404);
  });

  return {
    heard,
    rates,
    revoked,
    copied,
    stopped: () => stopped,
    holdAudio: v => { holdAudio = v; },
    finishClip: () => { const fn = pendingEnd; pendingEnd = null; fn?.(); },
    setShortTake: v => { shortTake = v; },
    setStallOnStop: v => { stallOnStop = v; },
    denyMic: v => { denyMic = v; }
  };
}

describe('React Full-Stack App — Student UX, Audio/Mic Edge Cases & Admin CRUD', () => {
  let env: MockEnv;

  beforeEach(() => {
    env = installFullStackMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('validates all 50 seeded Grade 6 dialogues (100 role prompts & speaker order)', () => {
    expect(G6_COURSE.lessons).toHaveLength(50);
    G6_COURSE.lessons.forEach((lesson, i) => {
      expect(lesson.lines[0].role).toBe(i < 42 ? 'teacher' : 'student');
      lesson.lines.forEach((line, n) => {
        const bank = lesson.prompts[n];
        expect(bank).toHaveLength(3);
        expect(new Set(bank).size).toBe(3);
        expect(line.en.includes(bank[0])).toBe(true);
        expect(bank.slice(1).some(d => line.en.includes(d))).toBe(false);
      });
    });
  });

  it('handles Student sign-in, 10-Day Stamp Board, pause/record/cancel/rate edge cases, Phrasebook, and simplified Menu', async () => {
    render(<App />);

    // Wait for Login screen & test invalid password first
    const userInput = await screen.findByPlaceholderText('student or admin');
    const passInput = screen.getByPlaceholderText('Enter password');
    fireEvent.change(userInput, { target: { value: 'student' } });
    fireEvent.change(passInput, { target: { value: 'badpass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect username or password');

    // Quick login as Student -> Option C 10-Day Stamp Board
    fireEvent.click(screen.getByRole('button', { name: 'Student demo' }));
    expect(await screen.findByRole('heading', { name: '0 of 50 done' })).toBeInTheDocument();
    expect(document.querySelectorAll('.stampCard')).toHaveLength(10);

    // Simplified Menu on Home: no Choose a day, no Parent / Teacher; toggle Slow (0.8x)
    fireEvent.click(screen.getByRole('button', { name: /Menu/i }));
    expect(screen.queryByRole('button', { name: /Choose a day/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Parent \/ Teacher/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Slow audio/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Jump straight into Day 1
    fireEvent.click(screen.getByRole('button', { name: /Start Day 1/i }));
    expect(screen.getByText('로봇이 일부 일자리를 대신하게 될지 궁금했어요.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Listen \(0\.8×\)/i })).toBeInTheDocument();

    // Wrong answer strikes out cleanly (flags dialogue as tricky); right answer enters Record phase
    fireEvent.click(screen.getByRole('button', { name: 'create new jobs' }));
    expect(screen.getByRole('button', { name: 'create new jobs' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'replace some jobs' }));
    expect(screen.getByRole('button', { name: /Record/i })).toBeInTheDocument();

    // Pause -> rapid Resume -> Pause -> click Record: Teacher must NEVER play during/after Record!
    env.holdAudio(true);
    fireEvent.click(screen.getByRole('button', { name: /Listen/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Pause/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Pause/i }));
    expect(screen.getByRole('button', { name: /Resume/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Resume/i }));
    expect(screen.getByRole('button', { name: /Pause/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Pause/i }));

    const heardBeforeRecord = env.heard.length;
    fireEvent.click(screen.getByRole('button', { name: /^Record$/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Stop/i })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Cancel/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Listen/i })).toBeDisabled();
    expect(env.heard.length).toBe(heardBeforeRecord);

    // Stop -> auto-plays ONLY learner's own recorded voice at 1.0x!
    env.holdAudio(false);
    fireEvent.click(screen.getByRole('button', { name: /Stop/i }));
    await waitFor(() => expect(env.heard.length).toBe(heardBeforeRecord + 1));
    expect(env.heard[env.heard.length - 1]).toMatch(/^blob:take-/);
    expect(env.rates[env.rates.length - 1]).toBe(1);
    expect(env.stopped()).toBeGreaterThan(0);

    // Cancel during stalled saving recovers cleanly and preserves previous take
    env.setStallOnStop(true);
    fireEvent.click(screen.getByRole('button', { name: /Record again/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Stop/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Stop/i }));
    expect(screen.getByRole('button', { name: /Cancel/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(screen.getByRole('button', { name: /Play my voice/i })).toBeInTheDocument();
    env.setStallOnStop(false);

    // Short take shows notice without wiping previous take
    env.setShortTake(true);
    fireEvent.click(screen.getByRole('button', { name: /Record again/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Stop/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Stop/i }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/short/i));
    expect(screen.getByRole('button', { name: /Play my voice/i })).toBeInTheDocument();
    env.setShortTake(false);

    // Return Home from Exercise via Menu -> Home row!
    fireEvent.click(screen.getByRole('button', { name: /Menu/i }));
    fireEvent.click(screen.getByRole('button', { name: /Home.*10-day board/i }));
    expect(await screen.findByRole('heading', { name: '1 of 50 done' })).toBeInTheDocument();
    expect(document.querySelectorAll('.stampCard')[0].querySelectorAll('i.filled')).toHaveLength(1);

    // Open Option 1 Phrasebook from Home bar -> verify Unit grouping, yellow highlights, Listen/Stop, Tricky filter & Practice jump
    fireEvent.click(screen.getByRole('button', { name: /Phrases/i }));
    expect(await screen.findByRole('heading', { name: 'Phrasebook' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Unit 1 · Warm-up' })).toBeInTheDocument();
    expect(document.querySelectorAll('mark.phraseMark').length).toBeGreaterThanOrEqual(100);
    expect(screen.getByRole('button', { name: 'All (50)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Tricky (1)' })).toBeInTheDocument();

    // Filter to Tricky (1) -> shows only Robots at work; Listen plays at Slow 0.82x and toggles Stop
    fireEvent.click(screen.getByRole('button', { name: 'Tricky (1)' }));
    expect(document.querySelectorAll('.phraseCard')).toHaveLength(1);
    expect(screen.getByText('Robots at work')).toBeInTheDocument();
    env.holdAudio(true);
    const heardBeforePhrase = env.heard.length;
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument());
    expect(env.heard.length).toBeGreaterThan(heardBeforePhrase);
    expect(env.rates[env.rates.length - 1]).toBeCloseTo(0.82, 2);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
    env.holdAudio(false);

    // Practice button jumps directly into that exercise, and top-left Home key returns to Home cleanly
    fireEvent.click(screen.getByRole('button', { name: /Practice/i }));
    expect(await screen.findByRole('heading', { name: 'Listen and fill in the blank.' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(await screen.findByRole('heading', { name: '1 of 50 done' })).toBeInTheDocument();

    // Simplified Menu -> direct 2-tap Reset progress (no nested Parent / Teacher screen)
    fireEvent.click(screen.getByRole('button', { name: /Menu/i }));
    fireEvent.click(screen.getByRole('button', { name: /Reset progress/i }));
    fireEvent.click(screen.getByRole('button', { name: /Tap again/i }));
    expect(await screen.findByRole('heading', { name: '0 of 50 done' })).toBeInTheDocument();
  });

  it('allows Admin to add, edit, preview as Student, and delete a course with zero clutter', async () => {
    render(<App />);
    const adminBtn = await screen.findByRole('button', { name: 'Admin demo' });
    fireEvent.click(adminBtn);

    expect(await screen.findByRole('heading', { name: 'Courses (1)' })).toBeInTheDocument();
    expect(screen.getByText('Grade 6 · Classroom English')).toBeInTheDocument();

    // Add a new Grade 5 course in 3 clicks
    fireEvent.click(screen.getByRole('button', { name: '+ New course' }));
    expect(screen.getByRole('heading', { name: 'New course' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Add dialogue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save course' }));

    expect(await screen.findByRole('heading', { name: 'Courses (2)' })).toBeInTheDocument();
    expect(screen.getByText('Grade 5 · Classroom English')).toBeInTheDocument();

    // Edit the Grade 5 course title
    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButtons[1]);
    const titleInput = screen.getByDisplayValue('Classroom English');
    fireEvent.change(titleInput, { target: { value: 'Zoom Basics' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save course' }));
    expect(await screen.findByText('Grade 5 · Zoom Basics')).toBeInTheDocument();

    // Preview in Student mode & practice the newly created Grade 5 course
    const openButtons = screen.getAllByRole('button', { name: 'Open' });
    fireEvent.click(openButtons[1]);
    expect(await screen.findByRole('heading', { name: '0 of 2 done' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Grade 5 · Zoom Basics' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Start Day 1/i }));
    fireEvent.click(screen.getByRole('button', { name: 'notebook ready' }));
    expect(screen.getByRole('button', { name: /Record/i })).toBeInTheDocument();

    // Return to Admin Panel via Menu and 2-tap Delete the custom course
    fireEvent.click(screen.getByRole('button', { name: /Menu/i }));
    fireEvent.click(screen.getByRole('button', { name: /Admin panel/i }));
    expect(await screen.findByRole('heading', { name: 'Courses (2)' })).toBeInTheDocument();
    const deleteBtns = screen.getAllByRole('button', { name: 'Delete' });
    fireEvent.click(deleteBtns[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByRole('heading', { name: 'Courses (1)' })).toBeInTheDocument();

    // Sign out cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('advances Home CTA to Continue Day 4 mid-day and Start Day 5 after finishing Day 4 out of order', async () => {
    const lessons = G6_COURSE.lessons;
    const day4Ids = lessons.slice(15, 20).map(l => l.id);
    const day10Ids = lessons.slice(45, 50).map(l => l.id);

    // Pure target logic checks (in-session and reload fallback)
    expect(getNextStudyTarget(lessons, [], null)).toEqual({ dayIndex: 0, lessonIndex: 0, dayDone: 0, allDone: false });
    expect(getNextStudyTarget(lessons, day4Ids.slice(0, 2), null)).toEqual({ dayIndex: 3, lessonIndex: 17, dayDone: 2, allDone: false });
    expect(getNextStudyTarget(lessons, day4Ids, 3)).toEqual({ dayIndex: 4, lessonIndex: 20, dayDone: 0, allDone: false });
    expect(getNextStudyTarget(lessons, day4Ids, null)).toEqual({ dayIndex: 4, lessonIndex: 20, dayDone: 0, allDone: false });
    expect(getNextStudyTarget(lessons, day10Ids, 9)).toEqual({ dayIndex: 0, lessonIndex: 0, dayDone: 0, allDone: false });
    expect(getNextStudyTarget(lessons, lessons.map(l => l.id), 9).allDone).toBe(true);

    // End-to-end UI flow: jump to Day 4, solve 2 -> Continue Day 4; finish Day 4 -> Start Day 5
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Student demo' }));
    expect(await screen.findByRole('button', { name: /Start Day 1/i })).toBeInTheDocument();

    const solveCurrentStudentLine = (lessonIdx: number) => {
      const lesson = lessons[lessonIdx];
      const studentPart = lesson.lines[0].role === 'student' ? 0 : 1;
      fireEvent.click(screen.getByRole('button', { name: lesson.prompts[studentPart][0] }));
    };

    // Click Day 4 card and finish 2 of 5 sets
    fireEvent.click(document.querySelectorAll('.stampCard')[3]);
    solveCurrentStudentLine(15);
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    solveCurrentStudentLine(16);

    // Return Home -> must highlight Day 4 and show "Continue Day 4"
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(await screen.findByRole('heading', { name: '2 of 50 done' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue Day 4/i })).toBeInTheDocument();
    expect(document.querySelectorAll('.stampCard')[3]).toHaveClass('current');
    expect(document.querySelectorAll('.stampCard')[0]).not.toHaveClass('current');

    // Click "Continue Day 4" -> resumes directly at Day 4 · 3 / 5 and finish remaining 3 sets
    fireEvent.click(screen.getByRole('button', { name: /Continue Day 4/i }));
    expect(screen.getByText('Day 4 · 3 / 5')).toBeInTheDocument();
    solveCurrentStudentLine(17);
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    solveCurrentStudentLine(18);
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    solveCurrentStudentLine(19);
    fireEvent.click(screen.getByRole('button', { name: /Finish day/i }));
    expect(await screen.findByRole('heading', { name: 'Day 4 complete!' })).toBeInTheDocument();

    // Return Home -> Day 4 is yellow (.done), CTA says "Start Day 5", Day 5 is highlighted (.current)
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(await screen.findByRole('heading', { name: '5 of 50 done' })).toBeInTheDocument();
    expect(document.querySelectorAll('.stampCard')[3]).toHaveClass('done');
    expect(document.querySelectorAll('.stampCard')[4]).toHaveClass('current');
    expect(screen.getByRole('button', { name: /Start Day 5/i })).toBeInTheDocument();

    // Clicking "Start Day 5" opens Day 5 · 1 / 5
    fireEvent.click(screen.getByRole('button', { name: /Start Day 5/i }));
    expect(screen.getByText('Day 5 · 1 / 5')).toBeInTheDocument();
  });
});
