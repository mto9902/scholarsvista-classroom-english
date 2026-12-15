import type { Course, CourseProgress, Role } from '../types';
import { tileBg } from '../audio/sound';

const DAY_SIZE = 5;

function majorityUnit(lessons: Course['lessons'], dayIdx: number): string {
  const slice = lessons.slice(dayIdx * DAY_SIZE, dayIdx * DAY_SIZE + DAY_SIZE);
  const counts = new Map<string, number>();
  for (const item of slice) {
    const u = item.unit || 'Practice';
    counts.set(u, (counts.get(u) || 0) + 1);
  }
  let best = slice[0]?.unit || 'Practice';
  let max = -1;
  for (const [u, c] of counts.entries()) {
    if (c > max) {
      max = c;
      best = u;
    }
  }
  return best;
}

interface HomeBoardProps {
  courses: Course[];
  course: Course;
  role: Role;
  progress: CourseProgress;
  onSelectCourse: (courseId: string) => void;
  onRoleChange: (role: Role) => void;
  onContinue: () => void;
  onOpenDay: (dayIndex: number) => void;
}

export function HomeBoard({
  courses,
  course,
  role,
  progress,
  onSelectCourse,
  onRoleChange,
  onContinue,
  onOpenDay
}: HomeBoardProps) {
  const lessons = course.lessons;
  const solvedSet = new Set(progress.solved[role]);
  const doneCount = lessons.filter(l => solvedSet.has(l.id)).length;
  const totalCount = lessons.length;
  const nextIndex = Math.max(0, lessons.findIndex(l => !solvedSet.has(l.id)));
  const activeDay = Math.floor(nextIndex / DAY_SIZE);
  const daysCount = Math.max(1, Math.ceil(totalCount / DAY_SIZE));

  const targetTile = lessons[nextIndex]?.tile || 1;
  const headline = totalCount > 0 && doneCount === totalCount
    ? `All ${totalCount} done!`
    : `${doneCount} of ${totalCount} done`;
  const ctaLabel = doneCount === 0
    ? 'Start Day 1'
    : doneCount === totalCount
      ? 'Practice Day 1'
      : `Continue Day ${activeDay + 1}`;

  return (
    <section id="home" className="home" aria-label="Study plan">
      <div className="homeHead">
        <div className="homeLead">
          <div className={`scene compact${doneCount === totalCount && totalCount > 0 ? ' done' : ''}`} aria-hidden="true">
            <div className="board" style={tileBg(targetTile)} />
          </div>
          <div className="homeCopy">
            <h1 id="homeTitle">{headline}</h1>
            <p lang="ko">{course.subtitle || '하루 5세트 · 10일 학습표'}</p>
          </div>
        </div>

        <div className="homeControls">
          <div className="roleToggle" role="group" aria-label="Practice role">
            <button
              type="button"
              className={`roleBtn${role === 'student' ? ' on' : ''}`}
              aria-pressed={role === 'student'}
              onClick={() => onRoleChange('student')}
            >
              Student
            </button>
            <button
              type="button"
              className={`roleBtn${role === 'teacher' ? ' on' : ''}`}
              aria-pressed={role === 'teacher'}
              onClick={() => onRoleChange('teacher')}
            >
              Teacher
            </button>
          </div>
          <button
            type="button"
            className="homeCta"
            disabled={totalCount === 0}
            onClick={onContinue}
          >
            <img alt="" src="/assets/icons/play.svg" />
            {ctaLabel}
          </button>
        </div>
      </div>

      {courses.length > 1 && (
        <div className="courseBar" role="tablist" aria-label="Courses">
          {courses.map(c => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={c.id === course.id}
              className={`courseTab${c.id === course.id ? ' on' : ''}`}
              onClick={() => onSelectCourse(c.id)}
            >
              {c.grade} · {c.title}
            </button>
          ))}
        </div>
      )}

      <div className={`stampGrid${daysCount < 5 ? ' compactGrid' : ''}`}>
        {Array.from({ length: daysCount }, (_, d) => {
          const slice = lessons.slice(d * DAY_SIZE, d * DAY_SIZE + DAY_SIZE);
          const dayDone = slice.filter(l => solvedSet.has(l.id)).length;
          const isDone = slice.length > 0 && dayDone === slice.length;
          const isCurrent = !isDone && d === activeDay && doneCount < totalCount;
          const unitLabel = majorityUnit(lessons, d);

          return (
            <button
              key={d}
              type="button"
              className={`stampCard${isDone ? ' done' : ''}${isCurrent ? ' current' : ''}`}
              aria-label={`Day ${d + 1}, ${unitLabel}, ${dayDone} of ${slice.length} done`}
              onClick={() => onOpenDay(d)}
            >
              <span className="stampDay">Day {d + 1}</span>
              <span className="dots" aria-hidden="true">
                {slice.map((_, k) => (
                  <i key={k} className={k < dayDone ? 'filled' : undefined} />
                ))}
              </span>
              <span className="stampUnit">{unitLabel}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
