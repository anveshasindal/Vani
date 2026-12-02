import styles from './StateOverlay.module.css';

const WAVE_BAR_COUNT = 7;

export function SpeakingView() {
  return (
    <div className={styles.overlay} data-testid="state-view-speaking" aria-hidden="true">
      <div className={styles.speakingAura} />
      <div className={styles.waveformWrap}>
        {Array.from({ length: WAVE_BAR_COUNT }, (_, idx) => (
          <span key={idx} className={styles.waveBar} />
        ))}
      </div>
    </div>
  );
}
