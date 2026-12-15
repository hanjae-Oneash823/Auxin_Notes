import type { ReactNode } from 'react';
import '@fontsource/silkscreen/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/dseg7-classic/latin-400.css';
import '@fontsource/inter/latin-900.css';
import './badges.css';

interface BadgeFrameProps {
  /** Integer zoom (1, 2, 4): the button is drawn at 88×31 and scaled, like an old GIF. */
  scale?: number;
  /** Alt-text equivalent, since the joke is drawn rather than written. */
  label: string;
  className: string;
  children: ReactNode;
}

/** The 88×31 bevelled box every button lives in. */
export function BadgeFrame({ scale = 1, label, className, children }: BadgeFrameProps) {
  return (
    <div role="img" aria-label={label} title={label} style={{ zoom: scale }} className={`badge ${className}`}>
      {children}
    </div>
  );
}
