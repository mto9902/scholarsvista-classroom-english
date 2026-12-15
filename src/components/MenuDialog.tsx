import { useEffect, useRef, useState } from 'react';
import type { Course, CourseProgress, Role, User } from '../types';

const DAY_SIZE = 5;
const ROLES_EN: Record<Role, string> = { student: 'Student', teacher: 'Teacher' };

interface MenuDialogProps {
  open: boolean;
  isHome: boolean;
  user: User;
  course: Course;
  lessonIndex: number;
  role: Role;
  slow: boolean;
  progress: CourseProgress;
  onClose: () => void;
  onToggleSlow: () => void;
  onSwapRole: () => void;
  onRetry: () => void;
  onJumpTo: (index: number, nextRole?: Role) => void;
  onResetProgress: () => void;
  onOpenAdmin?: () => void;
  onLogout: () => void;
}

type Sheet = 'menu' | 'days' | 'topics' | 'report';

export function MenuDialog({
  open,
  isHome,
  user,
  course,
  lessonIndex,
  role,
  slow,
  progress,
  onClose,
  onToggleSlow,
  onSwapRole,
  onRetry,
  onJumpTo,
  onResetProgress,
  onOpenAdmin,
  onLogout
}: MenuDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [sheet, setSheet] = useState<Sheet>('menu');
  const [dayView, setDayView] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [copied, setCopied] = useState(false);

  const lessons = course.lessons;
  const daysCount = Math.max(1, Math.ceil(lessons.length / DAY_SIZE));
  const currentDay = Math.floor(Math.min(lessonIndex, Math.max(0, lessons.length - 1)) / DAY_SIZE);
  const otherRole: Role = role === 'student' ? 'teacher' : 'student';

  const solvedS = new Set(progress.solved.student);
  const solvedT = new Set(progress.solved.teacher);
  const trickyS = new Set(progress.tricky.student);
  const trickyT = new Set(progress.tricky.teacher);

  const solvedRole = role === 'student' ? solvedS : solvedT;
  const trickyRole = role === 'student' ? trickyS : trickyT;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setSheet('menu');
      setDayView(currentDay);
      setConfirmReset(false);
      setCopied(false);
      if (!dialog.open) dialog.showModal?.();
    } else if (dialog.open) {
      dialog.close?.();
    }
  }, [open, currentDay]);

  if (!open) {
    return <dialog ref={dialogRef} id="picker" aria-labelledby="menuTitle" />;
  }

  function unitLabelForDay(d: number) {
    if (course.dayUnits?.[d]) return course.dayUnits[d];
    const slice = lessons.slice(d * DAY_SIZE, d * DAY_SIZE + DAY_SIZE);
    return slice[0]?.unit || `Day ${d + 1}`;
  }

  function dayDoneCount(d: number, r: Role) {
    const set = r === 'student' ? solvedS : solvedT;
    return lessons.slice(d * DAY_SIZE, d * DAY_SIZE + DAY_SIZE).filter(l => set.has(l.id)).length;
  }

  function buildSummaryText() {
    const lines = [
      `ScholarsVista ${course.grade} ${course.title} — Practice Summary (${user.displayName})`,
      `Student role: ${solvedS.size} / ${lessons.length}  |  Teacher role: ${solvedT.size} / ${lessons.length}`
    ];
    const items: string[] = [];
    for (const r of ['student', 'teacher'] as const) {
      const tSet = r === 'student' ? trickyS : trickyT;
      lessons.forEach((l, idx) => {
        if (!tSet.has(l.id)) return;
        const line = l.lines.find(x => x.role === r);
        if (line) {
          items.push(`- Day ${Math.floor(idx / DAY_SIZE) + 1} (${ROLES_EN[r]}) ${l.topic}: "${line.en}"`);
        }
      });
    }
    if (items.length) {
      lines.push('', 'Expressions to reinforce before Zoom class:', ...items.slice(0, 8));
    } else {
      lines.push('', 'No tricky lines flagged.');
    }
    return lines.join('\n');
  }

  function handleCopy() {
    const text = buildSummaryText();
    try { void navigator.clipboard?.writeText?.(text); } catch {}
    setCopied(true);
  }

  function handleReset() {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    onResetProgress();
  }

  const trickyList: Array<{ idx: number; role: Role; topic: string }> = [];
  for (const r of ['student', 'teacher'] as const) {
    const tSet = r === 'student' ? trickyS : trickyT;
    lessons.forEach((l, idx) => {
      if (tSet.has(l.id)) trickyList.push({ idx, role: r, topic: l.topic });
    });
  }

  const title =
    sheet === 'menu'
      ? 'Menu'
      : sheet === 'days'
        ? `Days · ${ROLES_EN[role]}`
        : sheet === 'report'
          ? 'Parent / Teacher'
          : `Day ${dayView + 1} · ${unitLabelForDay(dayView)}`;

  const backSheet: Sheet | '' =
    sheet === 'topics' ? 'days' : sheet === 'days' || sheet === 'report' ? 'menu' : '';

  return (
    <dialog
      ref={dialogRef}
      id="picker"
      aria-labelledby="menuTitle"
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => {
        if (e.target !== dialogRef.current) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
          onClose();
        }
      }}
    >
      <div className="dialogHead">
        {backSheet ? (
          <button type="button" className="menuBack" onClick={() => { setConfirmReset(false); setCopied(false); setSheet(backSheet); }}>
            <img alt="" src="/assets/icons/chevron-left.svg" />
            Back
          </button>
        ) : (
          <span />
        )}
        <h2 id="menuTitle">{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose}>
          <img alt="" src="/assets/icons/close.svg" />
        </button>
      </div>

      {sheet === 'menu' && (
        <>
          <button type="button" className="row" onClick={() => setSheet('days')}>
            <span>{isHome ? 'Browse all topics' : 'Choose a day'}</span>
            <span>
              {isHome ? ROLES_EN[role] : `Day ${currentDay + 1} · ${unitLabelForDay(currentDay)}`}
              <img alt="" src="/assets/icons/chevron-right.svg" />
            </span>
          </button>

          {!isHome && (
            <button type="button" className="row" onClick={() => { onSwapRole(); onClose(); }}>
              <span>Be the {otherRole}</span>
              <span>
                Now: {ROLES_EN[role]}
                <img alt="" src="/assets/icons/switch.svg" />
              </span>
            </button>
          )}

          <button type="button" className={`row${slow ? ' current' : ''}`} onClick={onToggleSlow}>
            <span>Slow audio (0.8×)</span>
            <span>
              {slow ? 'On' : 'Off'}
              {slow && <img alt="" src="/assets/icons/check.svg" />}
            </span>
          </button>

          {!isHome && (
            <button type="button" className="row" onClick={() => { onRetry(); onClose(); }}>
              <span>Try this one again</span>
              <span><img alt="" src="/assets/icons/reload.svg" /></span>
            </button>
          )}

          <button type="button" className="row" onClick={() => { setConfirmReset(false); setCopied(false); setSheet('report'); }}>
            <span>Parent / Teacher</span>
            <span>
              {solvedS.size + solvedT.size} / {lessons.length * 2}
              <img alt="" src="/assets/icons/book-open.svg" />
            </span>
          </button>

          {user.role === 'admin' && onOpenAdmin && (
            <button type="button" className="row" onClick={() => { onClose(); onOpenAdmin(); }}>
              <span>Admin panel</span>
              <span>
                Manage courses
                <img alt="" src="/assets/icons/chevron-right.svg" />
              </span>
            </button>
          )}

          <div className="reportActions">
            <button type="button" className="row" onClick={() => { onClose(); onLogout(); }}>
              <span>Sign out</span>
              <span>{user.displayName}</span>
            </button>
          </div>
        </>
      )}

      {sheet === 'days' &&
        Array.from({ length: daysCount }, (_, d) => {
          const slice = lessons.slice(d * DAY_SIZE, d * DAY_SIZE + DAY_SIZE);
          const cnt = slice.filter(l => solvedRole.has(l.id)).length;
          const hasFlag = slice.some(l => trickyRole.has(l.id));
          const glyph = cnt === slice.length && slice.length > 0 ? (hasFlag ? 'reload' : 'check') : 'chevron-right';
          return (
            <button
              key={d}
              type="button"
              className={`row${currentDay === d ? ' current' : ''}`}
              onClick={() => { setDayView(d); setSheet('topics'); }}
            >
              <span>Day {d + 1} · {unitLabelForDay(d)}</span>
              <span>
                {cnt} / {slice.length}
                <img alt="" src={`/assets/icons/${glyph}.svg`} />
              </span>
            </button>
          );
        })}

      {sheet === 'topics' &&
        lessons.slice(dayView * DAY_SIZE, dayView * DAY_SIZE + DAY_SIZE).map((l, offset) => {
          const idx = dayView * DAY_SIZE + offset;
          const isTricky = trickyRole.has(l.id);
          const isDone = solvedRole.has(l.id);
          const glyph = isDone ? (isTricky ? 'reload' : 'check') : 'chevron-right';
          return (
            <button
              key={l.id}
              type="button"
              className={`row${!isHome && idx === lessonIndex ? ' current' : ''}`}
              onClick={() => { onJumpTo(idx); onClose(); }}
            >
              <span>{l.topic}</span>
              <span>
                {isTricky ? 'Review' : ''}
                <img alt="" src={`/assets/icons/${glyph}.svg`} />
              </span>
            </button>
          );
        })}

      {sheet === 'report' && (
        <>
          <div className="reportTotals">
            <div><b>Student</b><span>{solvedS.size} / {lessons.length}</span></div>
            <div><b>Teacher</b><span>{solvedT.size} / {lessons.length}</span></div>
          </div>
          <div className="dayGrid">
            {Array.from({ length: daysCount }, (_, d) => {
              const sliceLen = lessons.slice(d * DAY_SIZE, d * DAY_SIZE + DAY_SIZE).length;
              const s = dayDoneCount(d, 'student');
              const t = dayDoneCount(d, 'teacher');
              return (
                <div key={d} className={`dayCell${s === sliceLen && t === sliceLen && sliceLen > 0 ? ' done' : ''}`}>
                  <b>D{d + 1}</b>
                  <span>S {s} · T {t}</span>
                </div>
              );
            })}
          </div>
          <div className="reportLabel">Practice before Zoom class</div>
          <div className="reportList">
            {trickyList.length === 0 ? (
              <p className="reportEmpty">No tricky lines flagged yet. · 아직 헷갈린 문장이 없어요.</p>
            ) : (
              trickyList.slice(0, 5).map(item => (
                <button
                  key={`${item.role}-${item.idx}`}
                  type="button"
                  className="row"
                  onClick={() => { onJumpTo(item.idx, item.role); onClose(); }}
                >
                  <span>{item.topic}</span>
                  <span>
                    D{Math.floor(item.idx / DAY_SIZE) + 1} · {ROLES_EN[item.role]}
                    <img alt="" src="/assets/icons/chevron-right.svg" />
                  </span>
                </button>
              ))
            )}
          </div>
          <div className="reportActions">
            <button type="button" className="row" onClick={handleCopy}>
              <span>{copied ? 'Copied summary!' : 'Copy note for parent / teacher'}</span>
              <span><img alt="" src={`/assets/icons/${copied ? 'check' : 'book-open'}.svg`} /></span>
            </button>
            <button type="button" className={`row${confirmReset ? ' current' : ''}`} onClick={handleReset}>
              <span>{confirmReset ? 'Tap again to clear all progress' : 'Reset progress'}</span>
              <span><img alt="" src="/assets/icons/reload.svg" /></span>
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
