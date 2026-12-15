import { useEffect, useMemo, useState } from 'react';
import type { Course, CourseProgress, Lesson, Role } from '../types';
import { Sound } from '../audio/sound';

interface PhrasebookProps {
  sound: Sound;
  course: Course;
  role: Role;
  slow: boolean;
  progress: CourseProgress;
  mediaResetNonce: number;
  onPractice: (lessonIndex: number) => void;
}

function renderWithHighlight(text: string, phrase?: string) {
  if (!phrase) return text;
  const idx = text.indexOf(phrase);
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="phraseMark">{text.slice(idx, idx + phrase.length)}</mark>
      {text.slice(idx + phrase.length)}
    </>
  );
}

export function Phrasebook({
  sound,
  course,
  role,
  slow,
  progress,
  mediaResetNonce,
  onPractice
}: PhrasebookProps) {
  const [filter, setFilter] = useState<'all' | 'tricky'>('all');
  const [playingId, setPlayingId] = useState<string | null>(null);

  const trickyIds = useMemo(() => {
    return new Set([...progress.tricky.student, ...progress.tricky.teacher]);
  }, [progress.tricky]);

  const indexedLessons = useMemo(
    () => course.lessons.map((lesson, idx) => ({ lesson, idx })),
    [course.lessons]
  );

  const trickyCount = useMemo(
    () => indexedLessons.filter(({ lesson }) => trickyIds.has(lesson.id)).length,
    [indexedLessons, trickyIds]
  );

  const visibleItems = useMemo(() => {
    if (filter === 'tricky') {
      return indexedLessons.filter(({ lesson }) => trickyIds.has(lesson.id));
    }
    return indexedLessons;
  }, [filter, indexedLessons, trickyIds]);

  // Group cleanly by workbook Unit in course order
  const groups = useMemo(() => {
    const out: Array<{ unit: string; unitNumber: number; items: Array<{ lesson: Lesson; idx: number }> }> = [];
    const unitOrder = new Map<string, number>();
    for (const entry of course.lessons) {
      const u = entry.unit || 'Practice';
      if (!unitOrder.has(u)) unitOrder.set(u, unitOrder.size + 1);
    }
    for (const item of visibleItems) {
      const u = item.lesson.unit || 'Practice';
      const last = out[out.length - 1];
      if (last && last.unit === u) {
        last.items.push(item);
      } else {
        out.push({ unit: u, unitNumber: unitOrder.get(u) || out.length + 1, items: [item] });
      }
    }
    return out;
  }, [course.lessons, visibleItems]);

  useEffect(() => {
    if (mediaResetNonce > 0) {
      sound.stop();
      setPlayingId(null);
    }
  }, [mediaResetNonce, sound]);

  useEffect(() => {
    return () => {
      sound.stop();
    };
  }, [sound]);

  function handleListen(lesson: Lesson) {
    if (playingId === lesson.id) {
      sound.stop();
      setPlayingId(null);
      return;
    }
    sound.stop();
    setPlayingId(lesson.id);
    const clips = lesson.lines.map((line, n) => ({
      n,
      role: line.role,
      url: line.audioUrl,
      text: line.en
    }));
    void sound.sequence(
      clips,
      () => {},
      () => setPlayingId(null),
      () => setPlayingId(null),
      slow ? 0.82 : 1
    );
  }

  return (
    <section className="phraseWrap" aria-label="Phrasebook">
      <div className="phraseHead">
        <div>
          <h1>Phrasebook</h1>
          <p lang="ko">핵심 표현 모아보기</p>
        </div>

        <div className="roleToggle" role="group" aria-label="Filter expressions">
          <button
            type="button"
            className={`roleBtn${filter === 'all' ? ' on' : ''}`}
            aria-pressed={filter === 'all'}
            onClick={() => {
              sound.stop();
              setPlayingId(null);
              setFilter('all');
            }}
          >
            All ({course.lessons.length})
          </button>
          <button
            type="button"
            className={`roleBtn${filter === 'tricky' ? ' on' : ''}`}
            aria-pressed={filter === 'tricky'}
            onClick={() => {
              sound.stop();
              setPlayingId(null);
              setFilter('tricky');
            }}
          >
            Tricky ({trickyCount})
          </button>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="phraseEmpty">
          <p>No tricky expressions yet.</p>
          <p lang="ko">아직 헷갈린 표현이 없어요. 연습 중에 틀린 표현이 자동으로 여기에 모여요.</p>
        </div>
      ) : (
        groups.map(group => (
          <div key={`${group.unitNumber}-${group.unit}`} className="phraseGroup">
            <h2 className="phraseUnit">Unit {group.unitNumber} · {group.unit}</h2>
            <div className="phraseList">
              {group.items.map(({ lesson, idx }) => {
                const isPlaying = playingId === lesson.id;
                const focusLine = lesson.lines.find(l => l.role === role) || lesson.lines[1];
                return (
                  <article key={lesson.id} className="phraseCard">
                    <div className="phraseBody">
                      <div className="phraseTopic">{lesson.topic}</div>
                      {lesson.lines.map((line, n) => (
                        <p key={n} className="phraseEn">
                          {renderWithHighlight(line.en, lesson.prompts[n]?.[0])}
                        </p>
                      ))}
                      <p lang="ko" className="phraseKo">{focusLine.ko}</p>
                    </div>
                    <div className="phraseActions">
                      <button
                        type="button"
                        className={`phraseBtn listenAction${isPlaying ? ' dark' : ''}`}
                        onClick={() => handleListen(lesson)}
                      >
                        <img alt="" src={`/assets/icons/${isPlaying ? 'stop-solid' : 'play'}.svg`} />
                        {isPlaying ? 'Stop' : 'Listen'}
                      </button>
                      <button
                        type="button"
                        className="phraseBtn"
                        onClick={() => {
                          sound.stop();
                          setPlayingId(null);
                          onPractice(idx);
                        }}
                      >
                        Practice
                        <img alt="" src="/assets/icons/chevron-right.svg" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ))
      )}
    </section>
  );
}
