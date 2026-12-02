import styles from './StateOverlay.module.css';

export function ProcessingView() {
  return (
    <div className={styles.overlay} data-testid="state-view-processing" aria-hidden="true">
      <div className={styles.processingPulse} />
      <div className={styles.processingOrbit} />
    </div>
  );
}
