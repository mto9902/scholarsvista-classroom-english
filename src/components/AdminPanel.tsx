import { useState } from 'react';
import type { Course, CourseInput, DialogueLine, Role, StudentCourseSummary, User } from '../types';
import { HeaderBar } from './HeaderBar';

const UNIT_OPTIONS = ['Warm-up', 'Input', 'Practice', 'Output', 'Closure', 'Zoom', 'Student-led'];
const DAY_SIZE = 5;

interface DraftLesson {
  id?: string;
  topic: string;
  unit: string;
  tile: number;
  firstSpeaker: Role;
  teacherEn: string;
  teacherKo: string;
  teacherMask: string;
  teacherDistractors: [string, string];
  teacherAudioUrl?: string;
  studentEn: string;
  studentKo: string;
  studentMask: string;
  studentDistractors: [string, string];
  studentAudioUrl?: string;
}

function lessonToDraft(lesson: Course['lessons'][number]): DraftLesson {
  const tIdx = lesson.lines.findIndex(l => l.role === 'teacher');
  const sIdx = lesson.lines.findIndex(l => l.role === 'student');
  const tLine = lesson.lines[tIdx >= 0 ? tIdx : 0];
  const sLine = lesson.lines[sIdx >= 0 ? sIdx : 1];
  const tPrompts = lesson.prompts[tIdx >= 0 ? tIdx : 0] || ['', '', ''];
  const sPrompts = lesson.prompts[sIdx >= 0 ? sIdx : 1] || ['', '', ''];

  return {
    id: lesson.id,
    topic: lesson.topic,
    unit: lesson.unit || 'Practice',
    tile: lesson.tile || 1,
    firstSpeaker: lesson.lines[0]?.role === 'student' ? 'student' : 'teacher',
    teacherEn: tLine?.en || '',
    teacherKo: tLine?.ko || '',
    teacherMask: tPrompts[0] || '',
    teacherDistractors: [tPrompts[1] || '', tPrompts[2] || ''],
    teacherAudioUrl: tLine?.audioUrl,
    studentEn: sLine?.en || '',
    studentKo: sLine?.ko || '',
    studentMask: sPrompts[0] || '',
    studentDistractors: [sPrompts[1] || '', sPrompts[2] || ''],
    studentAudioUrl: sLine?.audioUrl
  };
}

function emptyDraftLesson(index: number): DraftLesson {
  return {
    topic: index === 0 ? 'Morning check-in' : `Dialogue ${index + 1}`,
    unit: 'Warm-up',
    tile: (index % 50) + 1,
    firstSpeaker: 'teacher',
    teacherEn: 'Good morning! Are you ready to start today’s lesson?',
    teacherKo: '좋은 아침이에요! 오늘 수업을 시작할 준비 됐나요?',
    teacherMask: 'ready to start',
    teacherDistractors: ['ready to leave', 'ready to play'],
    studentEn: 'Yes, I have my notebook ready on my desk.',
    studentKo: '네, 책상 위에 공책을 준비해 두었어요.',
    studentMask: 'notebook ready',
    studentDistractors: ['lunch box ready', 'pencil missing']
  };
}

function draftToCourseInput(
  grade: string,
  title: string,
  subtitle: string,
  drafts: DraftLesson[]
): CourseInput {
  return {
    grade: grade.trim(),
    title: title.trim(),
    subtitle: subtitle.trim() || '하루 5세트 · 10일 학습표',
    lessons: drafts.map((d, i) => {
      const tLine: DialogueLine = {
        role: 'teacher',
        en: d.teacherEn.trim(),
        ko: d.teacherKo.trim(),
        ...(d.teacherAudioUrl ? { audioUrl: d.teacherAudioUrl } : {})
      };
      const sLine: DialogueLine = {
        role: 'student',
        en: d.studentEn.trim(),
        ko: d.studentKo.trim(),
        ...(d.studentAudioUrl ? { audioUrl: d.studentAudioUrl } : {})
      };
      const tPrompt = [d.teacherMask.trim(), d.teacherDistractors[0].trim(), d.teacherDistractors[1].trim()];
      const sPrompt = [d.studentMask.trim(), d.studentDistractors[0].trim(), d.studentDistractors[1].trim()];

      const lines: [DialogueLine, DialogueLine] = d.firstSpeaker === 'student' ? [sLine, tLine] : [tLine, sLine];
      const prompts: [string[], string[]] = d.firstSpeaker === 'student' ? [sPrompt, tPrompt] : [tPrompt, sPrompt];

      return {
        ...(d.id ? { id: d.id } : {}),
        topic: d.topic.trim(),
        unit: d.unit || 'Practice',
        tile: d.tile || ((i % 50) + 1),
        lines,
        prompts
      };
    })
  };
}

interface AdminPanelProps {
  user: User;
  courses: Course[];
  studentSummary: Record<string, StudentCourseSummary>;
  onCreateCourse: (payload: CourseInput) => Promise<Course>;
  onUpdateCourse: (id: string, payload: CourseInput) => Promise<Course>;
  onDeleteCourse: (id: string) => Promise<void>;
  onRestoreGrade6: () => Promise<void>;
  onPreviewStudent: (courseId?: string) => void;
  onLogout: () => void;
}

export function AdminPanel({
  user,
  courses,
  studentSummary,
  onCreateCourse,
  onUpdateCourse,
  onDeleteCourse,
  onRestoreGrade6,
  onPreviewStudent,
  onLogout
}: AdminPanelProps) {
  const [editingId, setEditingId] = useState<string | 'new' | null>(null);
  const [grade, setGrade] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [drafts, setDrafts] = useState<DraftLesson[]>([]);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const hasGrade6 = courses.some(c => c.id === 'g6-classroom-english');

  function startNewCourse() {
    setError('');
    setStatus('');
    setConfirmDeleteId(null);
    setEditingId('new');
    setGrade('Grade 5');
    setTitle('Classroom English');
    setSubtitle('하루 5세트 · 10일 학습표');
    setDrafts([emptyDraftLesson(0)]);
    setExpandedIdx(0);
  }

  function startEditCourse(course: Course) {
    setError('');
    setStatus('');
    setConfirmDeleteId(null);
    setEditingId(course.id);
    setGrade(course.grade);
    setTitle(course.title);
    setSubtitle(course.subtitle || '하루 5세트 · 10일 학습표');
    setDrafts(course.lessons.map(lessonToDraft));
    setExpandedIdx(null);
  }

  function closeEditor() {
    setEditingId(null);
    setExpandedIdx(null);
    setError('');
  }

  function updateDraft(idx: number, patch: Partial<DraftLesson>) {
    setDrafts(prev => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  }

  function addDialogue() {
    const nextIdx = drafts.length;
    setDrafts(prev => [...prev, emptyDraftLesson(nextIdx)]);
    setExpandedIdx(nextIdx);
  }

  function removeDialogue(idx: number) {
    if (drafts.length <= 1) {
      setError('A course needs at least 1 dialogue.');
      return;
    }
    setError('');
    setDrafts(prev => prev.filter((_, i) => i !== idx));
    if (expandedIdx === idx) setExpandedIdx(null);
    else if (expandedIdx !== null && expandedIdx > idx) setExpandedIdx(expandedIdx - 1);
  }

  async function handleSave() {
    if (busy) return;
    setError('');
    setStatus('');
    setBusy(true);
    try {
      const payload = draftToCourseInput(grade, title, subtitle, drafts);
      if (editingId === 'new') {
        const created = await onCreateCourse(payload);
        setStatus(`Created ${created.grade} · ${created.title}.`);
      } else if (editingId) {
        const updated = await onUpdateCourse(editingId, payload);
        setStatus(`Saved ${updated.grade} · ${updated.title}.`);
      }
      setEditingId(null);
      setExpandedIdx(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save course.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await onDeleteCourse(id);
      setConfirmDeleteId(null);
      setStatus('Course deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete course.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreG6() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onRestoreGrade6();
      setStatus('Restored Grade 6 workbook.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not restore Grade 6.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <HeaderBar
        left={
          editingId ? (
            <button type="button" className="key homeKey" onClick={closeEditor}>
              <img alt="" src="/assets/icons/chevron-left.svg" />
              Courses
            </button>
          ) : (
            <span className="brand">Classroom English</span>
          )
        }
        center={`Admin · ${user.displayName}`}
        right={
          <>
            {courses.length > 0 && (
              <button type="button" className="key adminKey" onClick={() => onPreviewStudent()}>
                Student view
              </button>
            )}
            <button type="button" className="key adminKey" onClick={onLogout}>
              Sign out
            </button>
          </>
        }
      />

      <main className="adminMain">
        <section className="adminWrap" aria-label="Course management">
          {editingId === null ? (
            <>
              <div className="adminHead">
                <div>
                  <h1>Courses ({courses.length})</h1>
                  <p className="adminSub">Add, edit, or remove classroom English courses.</p>
                  <a className="guideLink" href="/how-it-works" target="_blank" rel="noopener">How the app works</a>
                </div>
                <div className="adminHeadActions">
                  {!hasGrade6 && (
                    <button type="button" className="adminBtn" disabled={busy} onClick={handleRestoreG6}>
                      Restore Grade 6
                    </button>
                  )}
                  <button type="button" className="adminBtn dark" disabled={busy} onClick={startNewCourse}>
                    + New course
                  </button>
                </div>
              </div>

              {status && <p className="adminStatus" role="status">{status}</p>}
              {error && <p className="formError" role="alert">{error}</p>}

              {courses.length === 0 ? (
                <div className="adminEmpty">
                  <p>No courses yet. Create one or restore the Grade 6 workbook.</p>
                </div>
              ) : (
                <div className="adminList">
                  {courses.map(course => {
                    const days = Math.max(1, Math.ceil(course.lessons.length / DAY_SIZE));
                    const stats = studentSummary[course.id];
                    const confirming = confirmDeleteId === course.id;
                    return (
                      <div key={course.id} className="adminCard">
                        <div className="adminCardInfo">
                          <h2>{course.grade} · {course.title}</h2>
                          <p className="adminMeta">
                            {course.lessons.length} {course.lessons.length === 1 ? 'dialogue' : 'dialogues'} · {days} {days === 1 ? 'day' : 'days'}
                            {stats ? ` · Student ${stats.studentDone} / ${stats.total}` : ''}
                          </p>
                        </div>
                        <div className="adminCardActions">
                          <button type="button" className="adminBtn" onClick={() => onPreviewStudent(course.id)}>
                            Open
                          </button>
                          <button type="button" className="adminBtn" onClick={() => startEditCourse(course)}>
                            Edit
                          </button>
                          <button
                            type="button"
                            className={`adminBtn${confirming ? ' dark' : ''}`}
                            disabled={busy}
                            onClick={() => handleDelete(course.id)}
                          >
                            {confirming ? 'Confirm delete' : 'Delete'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="adminHead">
                <div>
                  <h1>{editingId === 'new' ? 'New course' : `Edit ${grade || 'course'}`}</h1>
                  <p className="adminSub">{drafts.length} {drafts.length === 1 ? 'dialogue' : 'dialogues'} · {Math.max(1, Math.ceil(drafts.length / DAY_SIZE))} {Math.ceil(drafts.length / DAY_SIZE) === 1 ? 'day' : 'days'}</p>
                </div>
                <div className="adminHeadActions">
                  <button type="button" className="adminBtn" disabled={busy} onClick={closeEditor}>
                    Cancel
                  </button>
                  <button type="button" className="adminBtn dark" disabled={busy} onClick={handleSave}>
                    {busy ? 'Saving…' : 'Save course'}
                  </button>
                </div>
              </div>

              {error && <p className="formError" role="alert">{error}</p>}

              <div className="adminFormGrid">
                <label className="field">
                  <span>Grade</span>
                  <input
                    type="text"
                    value={grade}
                    onChange={e => setGrade(e.target.value)}
                    placeholder="e.g. Grade 5"
                  />
                </label>
                <label className="field">
                  <span>Course title</span>
                  <input
                    type="text"
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    placeholder="Classroom English"
                  />
                </label>
                <label className="field">
                  <span>Subtitle (Korean)</span>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={e => setSubtitle(e.target.value)}
                    placeholder="하루 5세트 · 10일 학습표"
                  />
                </label>
              </div>

              <div className="adminSectionBar">
                <h2>Dialogues ({drafts.length})</h2>
                <button type="button" className="adminBtn" onClick={addDialogue}>
                  + Add dialogue
                </button>
              </div>

              <div className="dialogueList">
                {drafts.map((d, idx) => {
                  const isOpen = expandedIdx === idx;
                  return (
                    <div key={d.id || `new-${idx}`} className={`dialogueRow${isOpen ? ' open' : ''}`}>
                      <div className="dialogueSummary">
                        <div className="dialogueTitle">
                          <strong>#{idx + 1} · {d.topic || 'Untitled'}</strong>
                          <span>{d.unit} · {d.firstSpeaker === 'student' ? 'Student first' : 'Teacher first'}</span>
                        </div>
                        <div className="dialogueBtns">
                          <button
                            type="button"
                            className={`adminBtn small${isOpen ? ' dark' : ''}`}
                            onClick={() => setExpandedIdx(isOpen ? null : idx)}
                          >
                            {isOpen ? 'Done' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            className="adminBtn small"
                            aria-label={`Remove dialogue ${idx + 1}`}
                            onClick={() => removeDialogue(idx)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="dialogueEditor">
                          <div className="editorRow3">
                            <label className="field">
                              <span>Topic</span>
                              <input
                                type="text"
                                value={d.topic}
                                onChange={e => updateDraft(idx, { topic: e.target.value })}
                              />
                            </label>
                            <label className="field">
                              <span>Unit</span>
                              <select
                                value={d.unit}
                                onChange={e => updateDraft(idx, { unit: e.target.value })}
                              >
                                {UNIT_OPTIONS.map(u => <option key={u} value={u}>{u}</option>)}
                              </select>
                            </label>
                            <label className="field">
                              <span>First speaker</span>
                              <select
                                value={d.firstSpeaker}
                                onChange={e => updateDraft(idx, { firstSpeaker: e.target.value as Role })}
                              >
                                <option value="teacher">Teacher first</option>
                                <option value="student">Student first</option>
                              </select>
                            </label>
                          </div>

                          <div className="speakerBlock">
                            <b>Teacher line</b>
                            <div className="editorRow2">
                              <label className="field">
                                <span>English</span>
                                <input
                                  type="text"
                                  value={d.teacherEn}
                                  onChange={e => updateDraft(idx, { teacherEn: e.target.value })}
                                />
                              </label>
                              <label className="field">
                                <span>Korean</span>
                                <input
                                  type="text"
                                  value={d.teacherKo}
                                  onChange={e => updateDraft(idx, { teacherKo: e.target.value })}
                                />
                              </label>
                            </div>
                            <label className="field">
                              <span>Blank phrase (optional — auto-picked if blank)</span>
                              <input
                                type="text"
                                value={d.teacherMask}
                                onChange={e => updateDraft(idx, { teacherMask: e.target.value })}
                                placeholder="Exact words from Teacher English line"
                              />
                            </label>
                          </div>

                          <div className="speakerBlock">
                            <b>Student line</b>
                            <div className="editorRow2">
                              <label className="field">
                                <span>English</span>
                                <input
                                  type="text"
                                  value={d.studentEn}
                                  onChange={e => updateDraft(idx, { studentEn: e.target.value })}
                                />
                              </label>
                              <label className="field">
                                <span>Korean</span>
                                <input
                                  type="text"
                                  value={d.studentKo}
                                  onChange={e => updateDraft(idx, { studentKo: e.target.value })}
                                />
                              </label>
                            </div>
                            <label className="field">
                              <span>Blank phrase (optional — auto-picked if blank)</span>
                              <input
                                type="text"
                                value={d.studentMask}
                                onChange={e => updateDraft(idx, { studentMask: e.target.value })}
                                placeholder="Exact words from Student English line"
                              />
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </main>
    </>
  );
}
