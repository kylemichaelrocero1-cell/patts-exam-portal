// The last screen before a sitting starts.
//
// Almost every violation the monitor records is a student who did not know
// their device was going to do it: a notification steals focus, the screen
// sleeps, a cached tab is restored on top. The proctoring rules do not bend for
// any of that, so the only fair thing is to say plainly, once, what will be
// counted and what to turn off first. It is a checklist, not a quiz: nothing
// here is verifiable from the browser, so a tick is the student's own word.
// "I understand" stays off until every box is ticked, so each rule gets read.

import { useState } from 'react';
import Icon from './Icon';
import { lockRule } from '../lib/violationLimit.js';

const RULES = [
  {
    icon: 'bell-off',
    title: 'Silence every notification',
    body: 'Turn on Do Not Disturb / Focus. A banner from Messenger, email or Viber takes the focus off this page and is logged as a violation.',
  },
  {
    icon: 'message',
    title: 'Turn off chat heads and bubbles',
    body: 'Messenger chat heads, Android bubbles and any floating chat window must be off before you start — in Messenger\'s settings, and on Android under Settings → Notifications → Bubbles (on Samsung: Floating notifications). Anything opened over the exam hides the paper and is recorded as a violation.',
  },
  {
    icon: 'moon',
    title: 'Stop the screen from sleeping',
    body: 'Switch off auto-lock, auto-sleep and the screensaver. If the screen locks while you are thinking, coming back counts against you.',
  },
  {
    icon: 'battery',
    title: 'Charge the device, or plug it in',
    body: 'A device that dies mid-exam ends the sitting where it stands. Only what has been saved is submitted.',
  },
  {
    icon: 'eye-off',
    title: 'Use a private / incognito window',
    body: 'A normal window can restore old tabs, autofill, or pop up an extension over the exam. A fresh private window will not.',
  },
  {
    icon: 'layers',
    title: 'Close every other tab and app',
    // The sentence ends with the paper's own lock rule (sql/173).
    body: 'This portal should be the only thing open. Switching to anything else — even for a second — is recorded',
    endsWithLockRule: true,
  },
  {
    icon: 'wifi',
    title: 'Sit somewhere with a stable connection',
    body: 'Your answers save every few seconds. A connection that drops in and out risks losing the most recent ones.',
  },
  {
    icon: 'smartphone',
    title: 'On a phone, keep the page at normal size',
    body: 'If this page looks tiny, turn off "Desktop site" (iPhone: tap aA → Request Mobile Website) and set the zoom to 100%. Previous, Next and the question list are in the bar at the bottom of the screen.',
  },
  {
    icon: 'ban',
    title: 'Do not refresh, minimise or go back',
    body: 'Refreshing is counted as a violation. Use the Submit button when you are finished — nothing else ends the exam safely.',
  },
];

// "…is recorded, and four violations lock your paper until your instructor
// clears it." A paper that never locks (practice, or a limit of 0) says only
// that it is recorded — it used to promise a lock on every paper.
function withLockRule(body, exam) {
  const rule = lockRule(exam);
  return rule ? `${body}, and ${rule}.` : `${body}, and your instructor sees each one.`;
}

// The set a student tapped, said back to them before the paper opens: on a
// paper in sets (sql/116) the first set opened is the one they sit, and
// eight buttons side by side on a phone are easy to mis-tap.
export function ChosenSet({ exam, setChoice }) {
  if (!exam?.set_labels?.length || !setChoice) return null;
  return (
    <div style={{ marginTop: 12 }}>
      <span style={{ display: 'inline-block', background: 'var(--gold-bright, #F4D03F)', color: 'var(--navy-dark, #061829)',
        fontWeight: 800, fontSize: 15, padding: '4px 14px', borderRadius: 999, letterSpacing: '.02em' }}>
        Set {setChoice}
      </span>
      <p style={{ color: 'rgba(255,255,255,.75)', margin: '6px 0 0', fontSize: 12 }}>
        Not your set? Cancel and choose again. Once the paper opens, the set cannot be changed.
      </p>
    </div>
  );
}

export default function ExamReadinessModal({ exam, setChoice, onAcknowledge, onCancel }) {
  // Every box ticked before the paper can be opened: the student has to go
  // through the list, not tap straight past it.
  const [ticked, setTicked] = useState(() => new Set());
  const toggle = (title) => setTicked(prev => {
    const next = new Set(prev);
    if (next.has(title)) next.delete(title); else next.add(title);
    return next;
  });
  const remaining = RULES.length - ticked.size;
  const ready = remaining === 0;

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(6,24,41,.88)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1100, padding: 20 }}
      onClick={e => { if (e.target === e.currentTarget) onCancel?.(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="readiness-title"
    >
      <div style={{ background: 'var(--white)', borderRadius: 'var(--r-xl)', maxWidth: 560, width: '100%', maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: 'var(--s-xl)' }}>
        <div style={{ background: 'var(--navy)', padding: '24px 28px', borderBottom: '3px solid var(--gold)', flexShrink: 0 }}>
          <span aria-hidden="true" style={{
            width: 40, height: 40, borderRadius: 12, marginBottom: 12,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'rgba(244,208,63,.14)', border: '1px solid rgba(244,208,63,.35)',
          }}>
            <Icon name="shield-check" size={21} color="var(--gold-bright, #F4D03F)" />
          </span>
          <h2 id="readiness-title" style={{ color: 'white', margin: 0, fontSize: 18, fontWeight: 700 }}>
            Before you begin
          </h2>
          <p style={{ color: 'rgba(244,208,63,.85)', margin: '6px 0 0', fontSize: 13, fontWeight: 500 }}>
            {exam?.title}
          </p>
          <ChosenSet exam={exam} setChoice={setChoice} />
        </div>

        <div style={{ padding: '20px 28px', overflowY: 'auto', flex: 1 }}>
          <p style={{ margin: '0 0 16px', fontSize: 13.5, color: 'var(--text-2)', lineHeight: 1.6 }}>
            This exam is proctored. Your device is watched for anything that takes you off this
            page, and every incident reaches your instructor with a timestamp. Set the following up
            <strong> now</strong> — once the timer starts, fixing it counts as a violation too.
            Tick each one as you do it.
          </p>

          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
            {RULES.map(rule => {
              const on = ticked.has(rule.title);
              return (
                <li key={rule.title}>
                  {/* The whole row is the tap target: a bare checkbox is small on a phone. */}
                  <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '11px 13px', cursor: 'pointer', borderRadius: 'var(--r-md)',
                    border: `1.5px solid ${on ? 'var(--ok, #1A8A4A)' : 'var(--border)'}`,
                    background: on ? 'var(--ok-bg, #EAF7EF)' : 'var(--surface-2, #F7F8FA)' }}>
                    <input type="checkbox" checked={on} onChange={() => toggle(rule.title)}
                      style={{ width: 22, height: 22, flexShrink: 0, margin: '4px 0 0', accentColor: 'var(--navy)', cursor: 'pointer' }} />
                    <span aria-hidden="true" style={{
                      width: 30, height: 30, borderRadius: 8, flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: 'var(--navy-tint, #EAF0F8)', color: 'var(--navy)',
                    }}>
                      <Icon name={rule.icon} size={16} />
                    </span>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 700, fontSize: 13.5, color: 'var(--navy)' }}>{rule.title}</span>
                      <span style={{ display: 'block', fontSize: 12.5, color: 'var(--text-3)', marginTop: 3, lineHeight: 1.55 }}>{rule.endsWithLockRule ? withLockRule(rule.body, exam) : rule.body}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>

        <div style={{ padding: '12px 28px 22px', borderTop: '1px solid var(--border)', flexShrink: 0 }}>
          <p aria-live="polite" style={{ margin: '0 0 10px', fontSize: 12.5, fontWeight: 600, textAlign: 'center', color: ready ? 'var(--ok, #1A8A4A)' : 'var(--text-3)' }}>
            {ready ? 'All done. You can continue.' : `${ticked.size} of ${RULES.length} ticked — ${remaining} left`}
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" onClick={onCancel}
              style={{ flex: 1, background: 'var(--surface-2)', color: 'var(--text-2)', border: '1.5px solid var(--border)' }}>
              Not yet
            </button>
            <button type="button" onClick={onAcknowledge} disabled={!ready}
              style={{ flex: 2, background: 'var(--navy)', color: 'white', fontWeight: 700, opacity: ready ? 1 : .45, cursor: ready ? 'pointer' : 'not-allowed' }}>
              I understand — continue
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
