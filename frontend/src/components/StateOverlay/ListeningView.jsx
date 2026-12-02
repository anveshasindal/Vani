import styles from './StateOverlay.module.css';

export function ListeningView() {
  return (
    <div className={styles.overlay} data-testid="state-view-listening" aria-hidden="true">
      <div className={styles.listeningRingPrimary} />
      <div className={styles.listeningRingSecondary} />
    </div>
  );
}
