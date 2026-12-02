import { VANI_STATES } from '../../state/vaniStateMachine';
import styles from './MicButton.module.css';

const STATE_ARIA_LABELS = Object.freeze({
  [VANI_STATES.STATE_IDLE]: 'Tap microphone to start listening',
  [VANI_STATES.STATE_LISTENING]: 'Listening. Tap microphone to process',
  [VANI_STATES.STATE_PROCESSING]: 'Processing. Tap microphone to simulate response',
  [VANI_STATES.STATE_SPEAKING]: 'Speaking. Tap microphone to stop',
});

export function MicButton({ state, onClick }) {
  return (
    <button
      type="button"
      className={`${styles.micButton} ${styles[state]}`}
      onClick={onClick}
      aria-label={STATE_ARIA_LABELS[state]}
      data-testid="mic-button"
    >
      <svg
        className={styles.micIcon}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="9" y="2" width="6" height="11" rx="3" />
        <path d="M5 10a7 7 0 0 0 14 0" />
        <line x1="12" y1="17" x2="12" y2="21" />
        <line x1="8" y1="21" x2="16" y2="21" />
      </svg>
    </button>
  );
}
