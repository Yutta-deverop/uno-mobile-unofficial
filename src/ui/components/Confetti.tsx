import type { CSSProperties } from 'react';

const TONES = ['red', 'blue', 'yellow', 'green'] as const;

/** CSS-only confetti: 20 pieces, transform/opacity only. Hidden by reduced motion. */
export function Confetti() {
  const pieces = Array.from({ length: 20 }, (_, index) => {
    const style = {
      '--x': `${(index * 37 + 11) % 100}%`,
      '--delay': `${(index % 7) * 70}ms`,
      '--duration': `${2300 + (index % 5) * 120}ms`,
      '--drift': `${((index % 5) - 2) * 24}px`,
      '--rot': `${(index * 53) % 360}deg`,
      '--piece-color': `var(--uno-${TONES[index % TONES.length]})`,
      '--piece-w': index % 3 === 0 ? '7px' : '5px',
      '--piece-h': index % 4 === 0 ? '10px' : '14px',
    } as CSSProperties;
    return <span key={index} className="confetti__piece" style={style} />;
  });

  return (
    <div className="confetti" aria-hidden="true">
      {pieces}
    </div>
  );
}
