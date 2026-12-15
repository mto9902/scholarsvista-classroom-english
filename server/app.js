import express from 'express';
import {
  verifyPassword,
  createSessionToken,
  readSessionFromRequest,
  setSessionCookie,
  clearSessionCookie
} from './auth.js';

export function createApp(store) {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Attach verified session user if present
  app.use((req, _res, next) => {
    const session = readSessionFromRequest(req);
    if (session) {
      const user = store.findUserById(session.id);
      req.user = user ? store.publicUser(user) : null;
    } else {
      req.user = null;
    }
    next();
  });

  function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please sign in first.' });
    next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please sign in first.' });
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    next();
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, courses: store.listCourses().length });
  });

  app.get('/api/auth/me', (req, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/login', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: 'Enter both username and password.' });
    }
    const user = store.findUserByUsername(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Incorrect username or password.' });
    }
    const pub = store.publicUser(user);
    const token = createSessionToken(pub);
    setSessionCookie(res, token, req);
    return res.json({ user: pub });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  app.get('/api/courses', requireAuth, (req, res) => {
    const courses = store.listCourses();
    const payload = { courses };
    if (req.user.role === 'admin') {
      payload.studentSummary = store.getStudentSummary();
    }
    res.json(payload);
  });

  app.post('/api/courses', requireAdmin, (req, res) => {
    const result = store.createCourse(req.body);
    if (result.error) return res.status(400).json({ error: result.error });
    return res.status(201).json({ course: result.course });
  });

  app.post('/api/courses/restore-g6', requireAdmin, (_req, res) => {
    const result = store.restoreGrade6();
    return res.json({ course: result.course });
  });

  app.put('/api/courses/:id', requireAdmin, (req, res) => {
    const result = store.updateCourse(req.params.id, req.body);
    if (result.notFound) return res.status(404).json({ error: 'Course not found.' });
    if (result.error) return res.status(400).json({ error: result.error });
    return res.json({ course: result.course });
  });

  app.delete('/api/courses/:id', requireAdmin, (req, res) => {
    const result = store.deleteCourse(req.params.id);
    if (result.notFound) return res.status(404).json({ error: 'Course not found.' });
    return res.json({ deleted: result.deleted });
  });

  app.get('/api/progress', requireAuth, (req, res) => {
    res.json({ progress: store.getProgress(req.user.id) });
  });

  app.put('/api/progress/preferences', requireAuth, (req, res) => {
    const result = store.savePreferences(req.user.id, req.body || {});
    res.json({ progress: result.progress });
  });

  app.put('/api/progress/:courseId', requireAuth, (req, res) => {
    const result = store.saveCourseProgress(req.user.id, req.params.courseId, req.body || {});
    if (result.notFound) return res.status(404).json({ error: 'Course not found.' });
    res.json({ progress: result.progress });
  });

  app.delete('/api/progress', requireAuth, (req, res) => {
    const courseId = typeof req.query.courseId === 'string' ? req.query.courseId : '';
    const result = store.resetProgress(req.user.id, courseId);
    res.json({ progress: result.progress });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    return res.status(500).json({ error: 'Unexpected server error.' });
  });

  return app;
}
