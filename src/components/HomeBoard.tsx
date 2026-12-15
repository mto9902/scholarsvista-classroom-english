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

export interface StudyTarget {
  dayIndex: number;
  lessonIndex: number;
  dayDone: number;
  allDone: boolean;
}

export function getNextStudyTarget(
  lessons: Course['lessons'],
  solvedIds: string[],
  lastSolvedDay: number | null = null
): StudyTarget {
  const totalCount = lessons.length;
  if (totalCount === 0) {
    return { dayIndex: 0, lessonIndex: 0, dayDone: 0, allDone: false };
  }

  const solvedSet = new Set(solvedIds);
  const daysCount = Math.max(1, Math.ceil(totalCount / DAY_SIZE));
  const dayStats = Array.from({ length: daysCount }, (_, d) => {
    const start = d * DAY_SIZE;
    const slice = lessons.slice(start, start + DAY_SIZE);
    const done = slice.filter(l => solvedSet.has(l.id)).length;
    const firstUnsolvedOffset = slice.findIndex(l => !solvedSet.has(l.id));
    return {
      dayIndex: d,
      start,
      len: slice.length,
      done,
      complete: slice.length > 0 && done === slice.length,
      inProgress: done > 0 && done < slice.length,
      nextLessonIndex: firstUnsolvedOffset >= 0 ? start + firstUnsolvedOffset : start
    };
  });

  const totalDone = dayStats.reduce((sum, s) => sum + s.done, 0);
  if (totalDone === 0) {
    return { dayIndex: 0, lessonIndex: 0, dayDone: 0, allDone: false };
  }
  if (totalDone >= totalCount) {
    return { dayIndex: 0, lessonIndex: 0, dayDone: dayStats[0].done, allDone: true };
  }

  const pickForwardFrom = (anchorDay: number) => {
    for (let offset = 1; offset <= daysCount; offset++) {
      const candidate = dayStats[(anchorDay + offset) % daysCount];
      if (!candidate.complete) {
        return {
          dayIndex: candidate.dayIndex,
          lessonIndex: candidate.nextLessonIndex,
          dayDone: candidate.done,
          allDone: false
        };
      }
    }
    return { dayIndex: 0, lessonIndex: 0, dayDone: dayStats[0].done, allDone: true };
  };

  if (lastSolvedDay !== null && lastSolvedDay >= 0 && lastSolvedDay < daysCount) {
    const recent = dayStats[lastSolvedDay];
    if (recent.inProgress) {
      return {
        dayIndex: recent.dayIndex,
        lessonIndex: recent.nextLessonIndex,
        dayDone: recent.done,
        allDone: false
      };
    }
    if (recent.complete) {
      return pickForwardFrom(lastSolvedDay);
    }
  }

  // Fallback (e.g. after reload): prefer the latest in-progress day, otherwise advance after the highest completed day.
  for (let d = daysCount - 1; d >= 0; d--) {
    if (dayStats[d].inProgress) {
      return {
        dayIndex: d,
        lessonIndex: dayStats[d].nextLessonIndex,
        dayDone: dayStats[d].done,
        allDone: false
      };
    }
  }

  let highestCompleted = -1;
  for (let d = daysCount - 1; d >= 0; d--) {
    if (dayStats[d].complete) {
      highestCompleted = d;
      break;
    }
  }
  if (highestCompleted >= 0) {
    return pickForwardFrom(highestCompleted);
  }

  const firstOpen = dayStats.find(s => !s.complete) || dayStats[0];
  return {
    dayIndex: firstOpen.dayIndex,
    lessonIndex: firstOpen.nextLessonIndex,
    dayDone: firstOpen.done,
    allDone: false
  };
}

interface HomeBoardProps {
  courses: Course[];
  course: Course;
  role: Role;
  progress: CourseProgress;
  lastSolvedDay: number | null;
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
  lastSolvedDay,
  onSelectCourse,
  onRoleChange,
  onContinue,
  onOpenDay
}: HomeBoardProps) {
  const lessons = course.lessons;
  const solvedSet = new Set(progress.solved[role]);
  const doneCount = lessons.filter(l => solvedSet.has(l.id)).length;
  const totalCount = lessons.length;
  const target = getNextStudyTarget(lessons, progress.solved[role], lastSolvedDay);
  const activeDay = target.dayIndex;
  const daysCount = Math.max(1, Math.ceil(totalCount / DAY_SIZE));

  const targetTile = lessons[target.lessonIndex]?.tile || 1;
  const headline = totalCount > 0 && doneCount === totalCount
    ? `All ${totalCount} done!`
    : `${doneCount} of ${totalCount} done`;
  const ctaLabel = target.allDone
    ? 'Practice Day 1'
    : target.dayDone > 0
      ? `Continue Day ${activeDay + 1}`
      : `Start Day ${activeDay + 1}`;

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
