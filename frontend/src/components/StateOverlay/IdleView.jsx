import styles from './StateOverlay.module.css';

export function IdleView() {
  return (
    <div className={styles.overlay} data-testid="state-view-idle" aria-hidden="true">
      <div className={styles.idleRing} />
    </div>
  );
}
