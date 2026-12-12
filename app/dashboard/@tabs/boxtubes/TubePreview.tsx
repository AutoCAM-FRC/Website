import type { Orientation } from "./useTubeCamSetup";
import styles from "./tubeCam.module.css";

/** Schematic of how the tube sits on the machine: the long side runs along Y (vertical) or X (horizontal). */
export function TubePreview({ orientation }: { orientation: Orientation }) {
  const vertical = orientation === "vertical";
  return (
    <figure className={styles.preview} aria-label={vertical ? "Tube along Y" : "Tube along X"}>
      <svg viewBox="0 0 320 320" className={styles.previewSvg} aria-hidden="true">
        <g className={styles.tube}>
          {vertical ? (
            <>
              <rect x="135" y="30" width="50" height="240" rx="3" />
              <rect x="143" y="38" width="34" height="224" rx="2" className={styles.tubeInner} />
            </>
          ) : (
            <>
              <rect x="40" y="135" width="240" height="50" rx="3" />
              <rect x="48" y="143" width="224" height="34" rx="2" className={styles.tubeInner} />
            </>
          )}
        </g>
        <g className={styles.axes}>
          <line x1="24" y1="296" x2="84" y2="296" />
          <line x1="24" y1="296" x2="24" y2="236" />
          <path d="M84 296 l-7 -4 v8 z" />
          <path d="M24 236 l-4 7 h8 z" />
          <text x="90" y="300">X</text>
          <text x="20" y="228">Y</text>
        </g>
      </svg>
    </figure>
  );
}
