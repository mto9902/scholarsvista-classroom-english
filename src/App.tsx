import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Course,
  CourseInput,
  CourseProgress,
  Role,
  StudentCourseSummary,
  User,
  UserProgress
} from './types';
import { api } from './api/client';
import { Microphone, Sound } from './audio/sound';
import { HeaderBar } from './components/HeaderBar';
import { LoginScreen } from './components/LoginScreen';
import { HomeBoard, getNextStudyTarget } from './components/HomeBoard';
import { ExerciseStage } from './components/ExerciseStage';
import { Phrasebook } from './components/Phrasebook';
import { MenuDialog } from './components/MenuDialog';
import { AdminPanel } from './components/AdminPanel';

const DAY_SIZE = 5;

const EMPTY_COURSE_PROGRESS: CourseProgress = {
  solved: { student: [], teacher: [] },
  tricky: { student: [], teacher: [] }
};

const EMPTY_USER_PROGRESS: UserProgress = {
  slow: false,
  activeCourseId: '',
  courses: {}
};

type AppView = 'admin' | 'home' | 'phrasebook' | 'choose' | 'correct' | 'finish';

export function App() {
  const soundRef = useRef<Sound | null>(null);
  const micRef = useRef<Microphone | null>(null);
  if (!soundRef.current) soundRef.current = new Sound();
  if (!micRef.current) micRef.current = new Microphone();

  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [studentSummary, setStudentSummary] = useState<Record<string, StudentCourseSummary>>({});
  const [progress, setProgress] = useState<UserProgress>(EMPTY_USER_PROGRESS);
  const [activeCourseId, setActiveCourseId] = useState('');
  const [view, setView] = useState<AppView>('home');
  const [lessonIndex, setLessonIndex] = useState(0);
  const [role, setRole] = useState<Role>('student');
  const [lastSolvedDay, setLastSolvedDay] = useState<Record<Role, number | null>>({
    student: null,
    teacher: null
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [mediaResetNonce, setMediaResetNonce] = useState(0);
  const [loadError, setLoadError] = useState('');

  const loadWorkspace = useCallback(async (signedInUser: User) => {
    setLoadError('');
    const [courseRes, progRes] = await Promise.all([api.listCourses(), api.getProgress()]);
    setCourses(courseRes.courses);
    setStudentSummary(courseRes.studentSummary || {});
    setProgress(progRes.progress);
    soundRef.current?.setRate(progRes.progress.slow ? 0.82 : 1);

    const preferredId =
      courseRes.courses.some(c => c.id === progRes.progress.activeCourseId)
        ? progRes.progress.activeCourseId
        : courseRes.courses[0]?.id || '';
    setActiveCourseId(preferredId);
    setLastSolvedDay({ student: null, teacher: null });
    setView(signedInUser.role === 'admin' ? 'admin' : 'home');
    setLessonIndex(0);
    setMenuOpen(false);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { user: current } = await api.me();
        if (!active) return;
        setUser(current);
        if (current) {
          await loadWorkspace(current);
        }
      } catch {
        if (active) setLoadError('Could not connect to server.');
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
      soundRef.current?.stop();
      micRef.current?.discard();
    };
  }, [loadWorkspace]);

  const activeCourse = useMemo(() => {
    return courses.find(c => c.id === activeCourseId) || courses[0] || null;
  }, [courses, activeCourseId]);

  const courseProgress: CourseProgress = useMemo(() => {
    if (!activeCourse) return EMPTY_COURSE_PROGRESS;
    return progress.courses[activeCourse.id] || EMPTY_COURSE_PROGRESS;
  }, [activeCourse, progress]);

  // Preload upcoming MP3 pair when viewing Home so first click on Listen is instant
  useEffect(() => {
    if (view !== 'home' || !activeCourse || activeCourse.lessons.length === 0) return;
    const { lessonIndex: idx } = getNextStudyTarget(
      activeCourse.lessons,
      courseProgress.solved[role],
      lastSolvedDay[role]
    );
    const cur = activeCourse.lessons[idx];
    const nxt = activeCourse.lessons[(idx + 1) % activeCourse.lessons.length];
    soundRef.current?.preload([
      cur?.lines[0]?.audioUrl, cur?.lines[1]?.audioUrl,
      nxt?.lines[0]?.audioUrl, nxt?.lines[1]?.audioUrl
    ]);
  }, [view, activeCourse, courseProgress, role, lastSolvedDay]);

  function goHome() {
    soundRef.current?.stop();
    micRef.current?.discard();
    setMenuOpen(false);
    setView('home');
  }

  function goPhrasebook() {
    soundRef.current?.stop();
    micRef.current?.discard();
    setMenuOpen(false);
    setView('phrasebook');
  }

  async function handleLogin(username: string, password: string) {
    const { user: signedIn } = await api.login(username, password);
    setUser(signedIn);
    await loadWorkspace(signedIn);
  }

  async function handleLogout() {
    soundRef.current?.stop();
    micRef.current?.discard();
    setMenuOpen(false);
    try { await api.logout(); } catch {}
    setUser(null);
    setCourses([]);
    setProgress(EMPTY_USER_PROGRESS);
    setActiveCourseId('');
    setLastSolvedDay({ student: null, teacher: null });
    setView('home');
  }

  function handleSelectCourse(courseId: string) {
    setActiveCourseId(courseId);
    setLessonIndex(0);
    setLastSolvedDay({ student: null, teacher: null });
    setView('home');
    void api.savePreferences({ activeCourseId: courseId }).then(r => setProgress(r.progress)).catch(() => {});
  }

  function handleContinueHome() {
    if (!activeCourse || activeCourse.lessons.length === 0) return;
    const target = getNextStudyTarget(activeCourse.lessons, courseProgress.solved[role], lastSolvedDay[role]);
    setLessonIndex(target.lessonIndex);
    setView('choose');
  }

  function handleOpenDay(dayIdx: number) {
    if (!activeCourse) return;
    const solvedSet = new Set(courseProgress.solved[role]);
    const start = dayIdx * DAY_SIZE;
    const slice = activeCourse.lessons.slice(start, start + DAY_SIZE);
    const firstUnsolved = slice.findIndex(l => !solvedSet.has(l.id));
    setLessonIndex(firstUnsolved >= 0 ? start + firstUnsolved : start);
    setView('choose');
  }

  function handleSolve(lessonId: string, struggled: boolean) {
    if (!activeCourse) return;
    const solvedIdx = activeCourse.lessons.findIndex(l => l.id === lessonId);
    if (solvedIdx >= 0) {
      setLastSolvedDay(prev => ({ ...prev, [role]: Math.floor(solvedIdx / DAY_SIZE) }));
    }
    const cur = progress.courses[activeCourse.id] || EMPTY_COURSE_PROGRESS;
    const nextSolved = new Set(cur.solved[role]);
    nextSolved.add(lessonId);
    const nextTricky = new Set(cur.tricky[role]);
    if (struggled) nextTricky.add(lessonId);
    else nextTricky.delete(lessonId);

    const updatedCourseProg: CourseProgress = {
      solved: {
        ...cur.solved,
        [role]: [...nextSolved]
      },
      tricky: {
        ...cur.tricky,
        [role]: [...nextTricky]
      }
    };

    setProgress(prev => ({
      ...prev,
      courses: { ...prev.courses, [activeCourse.id]: updatedCourseProg }
    }));
    setView('correct');

    void api
      .saveCourseProgress(activeCourse.id, { ...updatedCourseProg, activeCourseId: activeCourse.id })
      .then(res => setProgress(res.progress))
      .catch(() => {});
  }

  function handleAdvance(nextIdx: number | null) {
    if (nextIdx !== null) {
      setLessonIndex(nextIdx);
      setView('choose');
    } else {
      setView('finish');
    }
  }

  function handleGoToLesson(idx: number, nextRole?: Role) {
    if (nextRole) setRole(nextRole);
    setLessonIndex(idx);
    setView('choose');
  }

  function handleToggleSlow() {
    const nextSlow = !progress.slow;
    soundRef.current?.setRate(nextSlow ? 0.82 : 1);
    setProgress(prev => ({ ...prev, slow: nextSlow }));
    void api.savePreferences({ slow: nextSlow }).then(res => setProgress(res.progress)).catch(() => {});
  }

  function handleResetProgress() {
    if (!activeCourse) return;
    setMenuOpen(false);
    soundRef.current?.stop();
    micRef.current?.discard();
    setProgress(prev => {
      const nextCourses = { ...prev.courses };
      delete nextCourses[activeCourse.id];
      return { ...prev, slow: false, courses: nextCourses };
    });
    soundRef.current?.setRate(1);
    setLastSolvedDay({ student: null, teacher: null });
    setRole('student');
    setView('home');
    void api.resetProgress(activeCourse.id).then(res => setProgress(res.progress)).catch(() => {});
  }

  async function refreshCourses() {
    const res = await api.listCourses();
    setCourses(res.courses);
    setStudentSummary(res.studentSummary || {});
    if (!res.courses.some(c => c.id === activeCourseId)) {
      setActiveCourseId(res.courses[0]?.id || '');
    }
  }

  async function handleCreateCourse(payload: CourseInput) {
    const { course } = await api.createCourse(payload);
    await refreshCourses();
    if (!activeCourseId) setActiveCourseId(course.id);
    return course;
  }

  async function handleUpdateCourse(id: string, payload: CourseInput) {
    const { course } = await api.updateCourse(id, payload);
    await refreshCourses();
    return course;
  }

  async function handleDeleteCourse(id: string) {
    await api.deleteCourse(id);
    await refreshCourses();
  }

  async function handleRestoreGrade6() {
    await api.restoreGrade6();
    await refreshCourses();
  }

  if (booting) {
    return (
      <>
        <HeaderBar left={<span className="brand">Classroom English</span>} center="ScholarsVista" />
        <main>
          <p className="bootText">Loading…</p>
        </main>
      </>
    );
  }

  if (loadError) {
    return (
      <>
        <HeaderBar left={<span className="brand">Classroom English</span>} center="ScholarsVista" />
        <main>
          <p className="formError" role="alert">{loadError}</p>
        </main>
      </>
    );
  }

  if (!user) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  if (user.role === 'admin' && view === 'admin') {
    return (
      <AdminPanel
        user={user}
        courses={courses}
        studentSummary={studentSummary}
        onCreateCourse={handleCreateCourse}
        onUpdateCourse={handleUpdateCourse}
        onDeleteCourse={handleDeleteCourse}
        onRestoreGrade6={handleRestoreGrade6}
        onPreviewStudent={courseId => {
          if (courseId) setActiveCourseId(courseId);
          setLessonIndex(0);
          setView('home');
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (!activeCourse) {
    return (
      <>
        <HeaderBar
          left={<span className="brand">Classroom English</span>}
          center="0 / 0"
          right={
            <>
              {user.role === 'admin' && (
                <button type="button" className="key adminKey" onClick={() => setView('admin')}>
                  Admin
                </button>
              )}
              <button type="button" className="key adminKey" onClick={handleLogout}>
                Sign out
              </button>
            </>
          }
        />
        <main>
          <div className="adminEmpty">
            <p>No courses available yet.</p>
          </div>
        </main>
      </>
    );
  }

  const isHome = view === 'home';
  const isPhrasebook = view === 'phrasebook';
  const doneCount = activeCourse.lessons.filter(l => courseProgress.solved[role].includes(l.id)).length;
  const safeIndex = Math.min(lessonIndex, Math.max(0, activeCourse.lessons.length - 1));
  const currentDay = Math.floor(safeIndex / DAY_SIZE);
  const dayLen = activeCourse.lessons.slice(currentDay * DAY_SIZE, currentDay * DAY_SIZE + DAY_SIZE).length;

  const leftBar = isHome ? (
    <span className="brand">{activeCourse.title}</span>
  ) : (
    <button type="button" className="key homeKey" data-act="home" onClick={goHome}>
      <img alt="" src="/assets/icons/chevron-left.svg" />
      Home
    </button>
  );

  const centerBar = isHome
    ? `${doneCount} / ${activeCourse.lessons.length}`
    : isPhrasebook
      ? 'Phrasebook'
      : `Day ${currentDay + 1}${view === 'finish' ? '' : ` · ${(safeIndex % DAY_SIZE) + 1} / ${dayLen}`}`;

  return (
    <>
      <HeaderBar
        left={leftBar}
        center={centerBar}
        right={
          <>
            {isHome && (
              <button type="button" className="key phraseKey" data-act="phrasebook" onClick={goPhrasebook}>
                <img alt="" src="/assets/icons/book-open.svg" />
                Phrases
              </button>
            )}
            <button
              type="button"
              className="key"
              data-act="menu"
              onClick={() => {
                setMediaResetNonce(n => n + 1);
                setMenuOpen(true);
              }}
            >
              <img alt="" src="/assets/icons/menu.svg" />
              Menu
            </button>
          </>
        }
      />

      <main className={isPhrasebook ? 'phraseMain' : undefined}>
        {isHome ? (
          <HomeBoard
            courses={courses}
            course={activeCourse}
            role={role}
            progress={courseProgress}
            lastSolvedDay={lastSolvedDay[role]}
            onSelectCourse={handleSelectCourse}
            onRoleChange={setRole}
            onContinue={handleContinueHome}
            onOpenDay={handleOpenDay}
          />
        ) : isPhrasebook ? (
          <Phrasebook
            sound={soundRef.current}
            course={activeCourse}
            role={role}
            slow={progress.slow}
            progress={courseProgress}
            mediaResetNonce={mediaResetNonce}
            onPractice={idx => handleGoToLesson(idx)}
          />
        ) : (
          <ExerciseStage
            sound={soundRef.current}
            mic={micRef.current}
            course={activeCourse}
            lessonIndex={safeIndex}
            role={role}
            mode={view === 'admin' ? 'choose' : view}
            slow={progress.slow}
            progress={courseProgress}
            mediaResetNonce={mediaResetNonce}
            onSolve={(lessonId, struggled) => handleSolve(lessonId, struggled)}
            onAdvance={handleAdvance}
            onGoToLesson={handleGoToLesson}
            onHome={goHome}
          />
        )}
      </main>

      <MenuDialog
        open={menuOpen}
        view={view === 'admin' ? 'home' : view}
        user={user}
        slow={progress.slow}
        onClose={() => setMenuOpen(false)}
        onHome={goHome}
        onPhrasebook={goPhrasebook}
        onToggleSlow={handleToggleSlow}
        onRetry={() => {
          setView('choose');
          setMediaResetNonce(n => n + 1);
        }}
        onResetProgress={handleResetProgress}
        onOpenAdmin={user.role === 'admin' ? () => { void refreshCourses(); setView('admin'); } : undefined}
        onLogout={handleLogout}
      />
    </>
  );
}
