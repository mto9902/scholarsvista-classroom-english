import { useState } from 'react';
import { tileBg } from '../audio/sound';
import '../styles/guide.css';

const repo = 'https://github.com/mto9902/scholarsvista-classroom-english';
const choices = ['replace some jobs', 'create new jobs', 'do our homework'];

function Source({ path }: { path: string }) {
  return <a className="source" href={repo + '/blob/main/' + path} target="_blank" rel="noopener">{path.split('/').pop()}</a>;
}

function Example() {
  const [tried, setTried] = useState<number[]>([]);
  const solved = tried.includes(0);
  const missed = tried.some(id => id !== 0);
  return (
    <section className="sample" aria-label="Try a sample question">
      <div className="sampleTitle">
        <h2>Day 1 / Robots at work</h2>
        <button onClick={() => setTried([])} disabled={!tried.length}>Reset</button>
      </div>
      <p>Listen to the student and tap the words you hear.</p>
      <audio controls preload="metadata" src="/assets/audio/01-1.mp3" aria-label="Student’s line" />
      <p className="sentence">I’ve been wondering whether robots will <mark>{solved ? choices[0] : '____________'}</mark>.</p>
      <div className="answers">
        {[1, 0, 2].map(id => (
          <button key={id} disabled={solved || tried.includes(id)}
            className={tried.includes(id) ? (id === 0 ? 'hit' : 'missed') : ''}
            onClick={() => setTried(prev => [...prev, id])}>{choices[id]}</button>
        ))}
      </div>
      <p className="result" role="status">
        {solved ? (missed
          ? 'Correct. In a lesson, you’d earn a stamp and find this line under Tricky because you needed another try.'
          : 'Correct on the first try. In a lesson, you’d earn one stamp and this line would stay off the Tricky list.')
          : missed ? 'That phrase didn’t match the recording. The app crosses it out so you can try another one.'
          : 'This example won’t change your progress.'}
      </p>
    </section>
  );
}

export function HowItWorks() {
  return (
    <>
      <header className="guideNav">
        <a className="key" href="/"><img alt="" src="/assets/icons/chevron-left.svg" />Back to app</a>
        <a className="key" href={repo} target="_blank" rel="noopener">View on GitHub</a>
      </header>
      <main className="guide">
        <div className="guideIntro">
          <div>
            <h1>How the app works</h1>
            <p>How does a tap turn into a stamp? Try the first question, then follow your answer through the code.</p>
          </div>
          <div className="scene compact" aria-hidden="true"><div className="board" style={tileBg(1)} /></div>
        </div>
        <Example />
        <section>
          <h2>Where does the question come from?</h2>
          <p>Think of the Grade 6 course as a box of 50 index cards. Each card holds a short conversation, a Korean translation, recordings and three choices for each speaker. The app groups five cards into each day.</p>
          <p>The first card is in <Source path="server/data/g6Seed.js" />. The part of the app that draws the exercise, <Source path="src/components/ExerciseStage.tsx" />, hides a phrase from the line you’re practising.</p>
        </section>
        <section>
          <h2>How does it know which answer is right?</h2>
          <p>The lesson stores the correct phrase first. The buttons appear in a different order, but each phrase keeps its original number. Computers often start counting at zero, so “replace some jobs” keeps number 0 even in the middle.</p>
          <details>
            <summary>Read the answer check in plain English</summary>
            <code>{'if (code !== 0) {'}</code>
            <p>“If the answer number isn’t zero, remember this try and wait for another tap.”</p>
            <code>{'const struggled = tried.length > 0;'}</code>
            <p>Once you get it right, the app asks, “Were there any earlier misses?” If yes, it puts this line on your Tricky list.</p>
          </details>
        </section>
        <section>
          <h2>What earns a stamp?</h2>
          <p>A correct tap earns the stamp. <Source path="src/App.tsx" /> adds the lesson number to your completed list for that role. Each number can appear only once, so repeating a lesson won’t give you two stamps.</p>
          <p><Source path="src/components/HomeBoard.tsx" /> reads that list to fill the dots on your board and find the next unfinished question. Teacher and student practice have separate lists.</p>
        </section>
        <section>
          <h2>Does the app grade my voice?</h2>
          <p>No. You can record your line and listen back to compare it with the example. <Source path="src/audio/sound.ts" /> handles the microphone and playback on your device. Your voice stays in the browser.</p>
        </section>
        <section>
          <h2>What gets saved?</h2>
          <p>The screen you use runs in your browser. React updates it when you tap. A separate program called the server handles sign-in, courses and progress.</p>
          <p>After a correct answer, <Source path="src/api/client.ts" /> sends your updated lists to the server. <Source path="server/app.js" /> checks who you are and <Source path="server/store.js" /> writes the lists to a file. On this demo site, that file is temporary, so progress and course edits can reset.</p>
          <details>
            <summary>How do admins change a lesson?</summary>
            <p>When an admin saves a change in <Source path="src/components/AdminPanel.tsx" />, the server checks that the account has permission to edit courses. Students see the new wording the next time they load the course.</p>
          </details>
        </section>
        <a className="repoLink" href={repo} target="_blank" rel="noopener">See all the code on GitHub</a>
      </main>
    </>
  );
}
