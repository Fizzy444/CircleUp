import styles from './brand.module.css';

export function CircleUpMark({ size = 24, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true" style={{ display: 'block' }}>
      <g transform="translate(512 512) scale(1.25) translate(-476 -512)">
        <path
          d="M 672.14 672.14 A 242 242 0 1 1 672.14 351.86"
          fill="none"
          stroke={color}
          strokeWidth={64}
          strokeLinecap="round"
        />
        <path
          d="M 556.07 645.28 A 144 144 0 1 1 603.30 417.66"
          fill="none"
          stroke={color}
          strokeWidth={34}
          strokeLinecap="round"
        />
        <circle cx={611} cy={611} r={26} fill={color} />
      </g>
    </svg>
  );
}

export function LoadingMark({ size = 112, color = '#f2f3f5' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" role="progressbar" aria-label="Loading CircleUp" style={{ display: 'block' }}>
      <g className={styles.spinOuter}>
        <path
          d="M 672.14 672.14 A 242 242 0 1 1 672.14 351.86"
          fill="none"
          stroke={color}
          strokeWidth={64}
          strokeLinecap="round"
        />
      </g>
      <g className={styles.spinInner}>
        <path
          d="M 556.07 645.28 A 144 144 0 1 1 603.30 417.66"
          fill="none"
          stroke={color}
          strokeWidth={34}
          strokeLinecap="round"
        />
        <circle cx={611} cy={611} r={26} fill={color} />
      </g>
    </svg>
  );
}

export function Brand() {
  return (
    <div className={styles.brand}>
      <span className={styles.mark}>
        <CircleUpMark size={22} />
      </span>
      CircleUp
    </div>
  );
}
