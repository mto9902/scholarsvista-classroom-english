import { useEffect, useMemo, useRef, useState } from 'react';
import type { Course, CourseProgress, Role } from '../types';
import { Microphone, Sound, tileBg } from '../audio/sound';

const DAY_SIZE = 5;
const ROLES_EN: Record<Role, string> = { student: 'Student', teacher: 'Teacher' };
const ROLES_KO: Record<Role, string> = { student: '학생', teacher: '선생님' };

function shuffleOrder(seed: number): number[] {
  const order = [0, 1, 2];
  let s = seed + 1;
  for (let j = order.length - 1; j > 0; j--) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const k = Math.floor((s / 4294967296) * (j + 1));
    [order[j], order[k]] = [order[k], order[j]];
  }
  return order;
}

type PlaybackState = null | { kind: 'model' | 'mine'; n: number; role: Role; paused: boolean };
type RecordingState = '' | 'request' | 'live' | 'saving';

interface ExerciseStageProps {
  sound: Sound;
  mic: Microphone;
  course: Course;
  lessonIndex: number;
  role: Role;
  mode: 'choose' | 'correct' | 'finish';
  slow: boolean;
  progress: CourseProgress;
  mediaResetNonce: number;
  onSolve: (lessonId: string, struggled: boolean, nextIdx: number | null) => void;
  onAdvance: (nextIdx: number | null) => void;
  onGoToLesson: (idx: number, nextRole?: Role) => void;
  onHome: () => void;
}

export function ExerciseStage({
  sound,
  mic,
  course,
  lessonIndex,
  role,
  mode,
  slow,
  progress,
  mediaResetNonce,
  onSolve,
  onAdvance,
  onGoToLesson,
  onHome
}: ExerciseStageProps) {
  const lessons = course.lessons;
  const safeIndex = Math.min(Math.max(0, lessonIndex), Math.max(0, lessons.length - 1));
  const lesson = lessons[safeIndex];
  const day = Math.floor(safeIndex / DAY_SIZE);
  const dayStart = day * DAY_SIZE;
  const daySlice = lessons.slice(dayStart, dayStart + DAY_SIZE);
  const solvedSet = useMemo(() => new Set(progress.solved[role]), [progress.solved, role]);
  const trickySet = useMemo(() => new Set(progress.tricky[role]), [progress.tricky, role]);
  const otherRole: Role = role === 'student' ? 'teacher' : 'student';

  const [order, setOrder] = useState<number[]>(() => shuffleOrder(safeIndex * 31 + (role === 'teacher' ? 7 : 1)));
  const [tried, setTried] = useState<number[]>([]);
  const [following, setFollowing] = useState<number | null>(null);
  const [playback, setPlayback] = useState<PlaybackState>(null);
  const [recording, setRecording] = useState<RecordingState>('');
  const [take, setTake] = useState('');
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [meter, setMeter] = useState<[number, number, number]>([28, 28, 28]);
  const [silentWarn, setSilentWarn] = useState(false);

  const takeRef = useRef('');
  const recordingRef = useRef<RecordingState>('');
  const playbackRef = useRef<PlaybackState>(null);
  takeRef.current = take;
  recordingRef.current = recording;
  playbackRef.current = playback;

  function clearTake() {
    if (takeRef.current) {
      try { URL.revokeObjectURL(takeRef.current); } catch {}
    }
    takeRef.current = '';
    setTake('');
  }

  function stopMedia() {
    sound.stop();
    mic.discard();
    setPlayback(null);
    setRecording('');
    setSeconds(0);
    setSilentWarn(false);
  }

  // Reset question state cleanly when lesson, role, or course changes
  useEffect(() => {
    stopMedia();
    clearTake();
    setError('');
    setTried([]);
    setFollowing(null);
    setOrder(shuffleOrder(safeIndex * 31 + (role === 'teacher' ? 7 : 1) + Date.now() % 97));
    // Preload current + next lesson MP3s immediately
    const cur = lessons[safeIndex];
    const nxt = lessons[(safeIndex + 1) % lessons.length];
    sound.preload([
      cur?.lines[0]?.audioUrl, cur?.lines[1]?.audioUrl,
      nxt?.lines[0]?.audioUrl, nxt?.lines[1]?.audioUrl
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id, safeIndex, role]);

  // Stop media whenever parent requests reset (e.g., Menu opened)
  useEffect(() => {
    if (mediaResetNonce > 0) stopMedia();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaResetNonce]);

  // Cleanup on unmount, tab hide, and Escape key
  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) return;
      if (recordingRef.current || playbackRef.current?.kind === 'mine') {
        stopMedia();
      } else if (playbackRef.current && !playbackRef.current.paused) {
        sound.pause();
        setPlayback(prev => (prev ? { ...prev, paused: true } : null));
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && (recordingRef.current || playbackRef.current)) {
        stopMedia();
      }
    };
    const onPageHide = () => {
      stopMedia();
      clearTake();
    };
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pagehide', onPageHide);
      stopMedia();
      clearTake();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!lesson) return null;

  const part = lesson.lines.findIndex(line => line.role === role);
  const activePart = part >= 0 ? part : 0;
  const words = lesson.prompts[activePart] || ['', '', ''];

  function computeFollowing(): number | null {
    const dayIndices = daySlice.map((_, offset) => dayStart + offset);
    const revisit = daySlice.every(l => solvedSet.has(l.id));
    const currentPos = safeIndex - dayStart;
    const remaining = dayIndices
      .slice(currentPos + 1)
      .concat(dayIndices.slice(0, currentPos))
      .find(i => !solvedSet.has(lessons[i].id) && i !== safeIndex);
    if (remaining !== undefined) return remaining;
    if (revisit && currentPos < daySlice.length - 1) return safeIndex + 1;
    return null;
  }

  function handlePlayModel() {
    if (recording || mode === 'finish') return;
    if (playback?.kind === 'model') {
      if (playback.paused) {
        sound.resume();
        setPlayback({ ...playback, paused: false });
      } else {
        sound.pause();
        setPlayback({ ...playback, paused: true });
      }
      return;
    }
    stopMedia();
    setError('');
    const clips = lesson.lines.map((line, n) => ({
      n,
      role: line.role,
      url: line.audioUrl,
      text: line.en
    }));
    void sound.sequence(
      clips,
      item => setPlayback({ kind: 'model', n: item.n, role: item.role, paused: false }),
      () => setPlayback(null),
      () => {
        setPlayback(null);
        setError('Couldn’t play the sound. Please try again. · 소리가 나지 않았어요. 다시 눌러 보세요.');
      },
      slow ? 0.82 : 1
    );
  }

  function handlePlayMine(overrideUrl?: string) {
    const url = overrideUrl || takeRef.current;
    if (recordingRef.current && !overrideUrl) return;
    if (!url) return;
    if (!overrideUrl && playbackRef.current?.kind === 'mine') {
      sound.stop();
      setPlayback(null);
      return;
    }
    sound.stop();
    setError('');
    void sound.sequence(
      [{ n: activePart, role, url }],
      item => setPlayback({ kind: 'mine', n: item.n, role: item.role, paused: false }),
      () => setPlayback(null),
      () => {
        setPlayback(null);
        setError('Couldn’t play your recording. Try recording again. · 녹음을 재생하지 못했어요. 다시 녹음해 보세요.');
      },
      1 // Learner's own voice ALWAYS plays at natural 1.0x speed.
    );
  }

  function handleChoose(code: number) {
    if (mode !== 'choose' || tried.includes(code)) return;
    setError('');
    if (code !== 0) {
      setTried(prev => [...prev, code]);
      return;
    }
    stopMedia();
    const struggled = tried.length > 0;
    const nextIdx = computeFollowing();
    setFollowing(nextIdx);
    onSolve(lesson.id, struggled, nextIdx);
  }

  function handleRecord() {
    if (recording || mode !== 'correct') return;
    stopMedia();
    setError('');
    setRecording('request');
    setSeconds(0);
    setSilentWarn(false);
    void mic.request({
      start() {
        setRecording('live');
      },
      tick(t) {
        setSeconds(t);
      },
      level(norm, silentMs) {
        setMeter([
          Math.max(22, Math.min(100, Math.round(norm * 85 + 15))),
          Math.max(28, Math.min(100, Math.round(norm * 100 + 20))),
          Math.max(20, Math.min(100, Math.round(norm * 75 + 14)))
        ]);
        setSilentWarn(silentMs >= 3000);
      },
      ready() {
        clearTake();
        const url = mic.url;
        mic.url = '';
        takeRef.current = url;
        setTake(url);
        setRecording('');
        setSilentWarn(false);
        // Auto-play ONLY the learner's own recorded voice at 1.0x
        handlePlayMine(url);
      },
      failed(message) {
        setRecording('');
        setSilentWarn(false);
        setError(
          message + ' ' + (message.includes('short')
            ? '조금 더 길게 말해 보세요.'
            : '녹음 없이도 다음 대화로 갈 수 있어요.')
        );
      }
    });
  }

  function handleStopTake() {
    if (recording !== 'live') return;
    setRecording('saving');
    setSilentWarn(false);
    mic.stop();
  }

  function handleCancelTake() {
    if (!recording) return;
    stopMedia();
    setError('');
  }

  const timerText = `0:${String(seconds).padStart(2, '0')}`;
  const done = mode === 'finish';
  const pose = done
    ? 'done'
    : playback?.role || (recording ? role : (mode === 'correct' ? role : lesson.lines[0].role));

  const dayTrickyIndices = daySlice
    .map((l, offset) => (trickySet.has(l.id) ? dayStart + offset : -1))
    .filter(i => i >= 0);

  const allSolved = lessons.length > 0 && lessons.every(l => solvedSet.has(l.id));
  const daysCount = Math.max(1, Math.ceil(lessons.length / DAY_SIZE));
  let nextDayTarget = 0;
  for (let j = 1; j <= daysCount; j++) {
    const d = (day + j) % daysCount;
    const start = d * DAY_SIZE;
    const firstUnsolved = lessons.slice(start, start + DAY_SIZE).findIndex(l => !solvedSet.has(l.id));
    if (firstUnsolved !== -1) {
      nextDayTarget = start + firstUnsolved;
      break;
    }
  }
  const tomorrowNum = Math.floor(nextDayTarget / DAY_SIZE) + 1;

  function renderEnglishWithBlank(en: string, phrase: string) {
    const idx = phrase ? en.indexOf(phrase) : -1;
    if (idx === -1) return en;
    return (
      <>
        {en.slice(0, idx)}
        <span className="blank" role="img" aria-label="missing words" />
        {en.slice(idx + phrase.length)}
      </>
    );
  }

  return (
    <>
      <div
        className={`scene ${pose}`}
        id="scene"
        role="img"
        aria-label={
          done
            ? 'Teacher and student celebrating'
            : playback
              ? `${pose === 'teacher' ? 'Teacher' : 'Student'} speaking. ${lesson.topic}.`
              : `${lesson.topic}. Teacher and student in class.`
        }
      >
        {done ? (
          <div className="board score" aria-hidden="true">
            {daySlice.length} / {daySlice.length}
          </div>
        ) : (
          <div className="board" aria-hidden="true" style={tileBg(lesson.tile)} />
        )}
      </div>

      {!done && (
        <section id="script" aria-label="Conversation">
          {lesson.lines.map((line, n) => {
            const mine = n === activePart;
            const speaking = playback?.n === n && !playback.paused;
            const label = ROLES_EN[line.role] + (mine ? ' (you)' : '');
            return (
              <div
                key={n}
                className={`turn${mine ? ' learner' : ''}${speaking ? ' active' : ''}`}
              >
                <span className="who">
                  {speaking && <img alt="" src="/assets/icons/volume-2.svg" />}
                  <span>{label}</span>
                </span>
                <div className="speech">
                  <div className="english">
                    <span className={mine && mode === 'correct' ? 'highlight' : undefined}>
                      {mine && mode === 'choose' ? renderEnglishWithBlank(line.en, words[0]) : line.en}
                    </span>
                  </div>
                  <p lang="ko">{line.ko}</p>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {!done && (
        <div id="listen">
          {playback?.kind === 'model' ? (
            <button type="button" className="listenBtn dark" data-act="model" onClick={handlePlayModel}>
              <img alt="" src={`/assets/icons/${playback.paused ? 'play' : 'pause'}.svg`} />
              {playback.paused ? 'Resume' : 'Pause'}
            </button>
          ) : (
            <button
              type="button"
              className="listenBtn"
              data-act="model"
              disabled={Boolean(recording)}
              onClick={handlePlayModel}
            >
              <img alt="" src="/assets/icons/volume-2.svg" />
              {slow ? 'Listen (0.8×)' : 'Listen'}
            </button>
          )}
        </div>
      )}

      <section id="task" aria-labelledby="prompt">
        <div id="instruction" aria-live="polite" aria-atomic="true">
          {done ? (
            <>
              <h1 id="prompt">
                {allSolved ? `You finished all ${lessons.length} conversations!` : `Day ${day + 1} complete!`}
              </h1>
              <p lang="ko">
                {allSolved
                  ? `${ROLES_KO[role]} 역할로 대화 ${lessons.length}개를 모두 완성했어요!`
                  : dayTrickyIndices.length > 0
                    ? `${ROLES_KO[role]} 역할로 오늘의 대화를 마쳤어요. 헷갈린 ${dayTrickyIndices.length}개를 다시 연습해 볼까요?`
                    : `${ROLES_KO[role]} 역할로 오늘의 대화를 모두 완성했어요! 반대 역할도 해 보세요.`}
              </p>
            </>
          ) : mode === 'choose' ? (
            <>
              <h1 id="prompt">{tried.length > 0 ? 'Try another phrase.' : 'Listen and fill in the blank.'}</h1>
              <p lang="ko">
                {tried.length > 0 ? '다른 표현을 골라 보세요.' : '대화를 듣고 빈칸에 알맞은 말을 골라 보세요.'}
              </p>
            </>
          ) : recording === 'request' ? (
            <>
              <h1 id="prompt">Allow the microphone.</h1>
              <p lang="ko">마이크 사용을 허용해 주세요.</p>
            </>
          ) : recording === 'live' ? (
            <>
              <h1 id="prompt">Say the yellow line now.</h1>
              <p lang="ko">노란색 문장을 다 말하면 정지를 누르세요.</p>
            </>
          ) : recording === 'saving' ? (
            <>
              <h1 id="prompt">Saving your voice…</h1>
              <p lang="ko">목소리를 다듬고 있어요.</p>
            </>
          ) : take ? (
            playback?.kind === 'mine' ? (
              <>
                <h1 id="prompt">Hear your voice.</h1>
                <p lang="ko">녹음한 내 목소리를 들어 보세요.</p>
              </>
            ) : (
              <>
                <h1 id="prompt">
                  <img alt="" src="/assets/icons/check.svg" />
                  Hear your voice, or go next.
                </h1>
                <p lang="ko">내 목소리를 다시 듣거나 다음으로 넘어가세요.</p>
              </>
            )
          ) : error ? (
            <>
              <h1 id="prompt">Read the yellow line aloud.</h1>
              <p lang="ko">노란색 문장을 소리 내어 읽어 보세요.</p>
            </>
          ) : (
            <>
              <h1 id="prompt">
                <img alt="" src="/assets/icons/check.svg" />
                Correct! Record your line.
              </h1>
              <p lang="ko">정답이에요! 노란색 문장을 녹음해 보세요.</p>
            </>
          )}
        </div>

        <div id="actions">
          {done ? (
            <>
              {dayTrickyIndices.length > 0 && (
                <button
                  type="button"
                  className="choice dark"
                  onClick={() => onGoToLesson(dayTrickyIndices[0])}
                >
                  <img alt="" src="/assets/icons/reload.svg" />
                  Review tricky ({dayTrickyIndices.length})
                </button>
              )}
              <button
                type="button"
                className={`choice${allSolved && dayTrickyIndices.length === 0 ? ' dark' : ''}`}
                onClick={() => onGoToLesson(allSolved ? 0 : dayStart, otherRole)}
              >
                <img alt="" src="/assets/icons/switch.svg" />
                Be the {otherRole}
              </button>
              {allSolved ? (
                <button type="button" className="choice" onClick={onHome}>
                  <img alt="" src="/assets/icons/calendar.svg" />
                  Study board
                </button>
              ) : (
                <button
                  type="button"
                  className={`choice${dayTrickyIndices.length === 0 ? ' dark' : ''}`}
                  onClick={() => onGoToLesson(nextDayTarget)}
                >
                  <img alt="" src="/assets/icons/play.svg" />
                  Start day {tomorrowNum}
                </button>
              )}
            </>
          ) : mode === 'choose' ? (
            order.map(id => {
              const miss = tried.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  className={`choice${miss ? ' miss' : ''}`}
                  data-act={`answer${id}`}
                  disabled={miss}
                  onClick={() => handleChoose(id)}
                >
                  {words[id]}
                </button>
              );
            })
          ) : recording === 'request' ? (
            <button type="button" className="choice" data-act="cancel" onClick={handleCancelTake}>
              <img alt="" src="/assets/icons/close.svg" />
              Cancel
            </button>
          ) : recording === 'live' ? (
            <>
              <button type="button" className="choice dark" data-act="stop" onClick={handleStopTake}>
                <img alt="" src="/assets/icons/stop-solid.svg" />
                Stop <span id="timer">{timerText}</span>
                <span className="meter" id="meter" aria-hidden="true">
                  <i style={{ height: `${meter[0]}%` }} />
                  <i style={{ height: `${meter[1]}%` }} />
                  <i style={{ height: `${meter[2]}%` }} />
                </span>
              </button>
              <button type="button" className="choice" data-act="cancel" onClick={handleCancelTake}>
                <img alt="" src="/assets/icons/close.svg" />
                Cancel
              </button>
            </>
          ) : recording === 'saving' ? (
            <>
              <button type="button" className="choice" disabled>
                Saving…
              </button>
              <button type="button" className="choice" data-act="cancel" onClick={handleCancelTake}>
                <img alt="" src="/assets/icons/close.svg" />
                Cancel
              </button>
            </>
          ) : take ? (
            <>
              <button
                type="button"
                className={`choice${playback?.kind === 'mine' ? ' dark' : ''}`}
                data-act="mine"
                onClick={() => handlePlayMine()}
              >
                <img alt="" src={`/assets/icons/${playback?.kind === 'mine' ? 'stop-solid' : 'play'}.svg`} />
                {playback?.kind === 'mine' ? 'Stop' : 'Play my voice'}
              </button>
              <button type="button" className="choice" data-act="record" onClick={handleRecord}>
                <img alt="" src="/assets/icons/mic.svg" />
                Record again
              </button>
              <button
                type="button"
                className="choice dark"
                data-act="next"
                onClick={() => onAdvance(following)}
              >
                {following === null ? 'Finish day' : following === safeIndex + 1 ? 'Next' : `Go to ${(following % DAY_SIZE) + 1} / ${daySlice.length}`}
                <img alt="" src="/assets/icons/chevron-right.svg" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`choice${error ? '' : ' dark'}`}
                data-act="record"
                onClick={handleRecord}
              >
                <img alt="" src="/assets/icons/mic.svg" />
                {error ? 'Try recording' : 'Record'}
              </button>
              <button
                type="button"
                className={`choice${error ? ' dark' : ''}`}
                data-act="next"
                onClick={() => onAdvance(following)}
              >
                {following === null ? 'Finish day' : following === safeIndex + 1 ? 'Next' : `Go to ${(following % DAY_SIZE) + 1} / ${daySlice.length}`}
                <img alt="" src="/assets/icons/chevron-right.svg" />
              </button>
            </>
          )}
        </div>
      </section>

      <p id="notice" role="status">
        {error || (silentWarn
          ? 'Can’t hear your mic yet — speak a bit louder or check your microphone. · 마이크 소리가 들리지 않아요.'
          : '')}
      </p>
    </>
  );
}
