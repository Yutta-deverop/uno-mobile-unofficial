import type { ReactNode } from 'react';

export interface TurnBannerProps {
  children: ReactNode;
  tone?: 'you' | 'opponent' | 'waiting' | 'result';
  className?: string;
}

/** Live turn indicator. Colour is reinforced by the text itself. */
export function TurnBanner({ children, tone = 'opponent', className = '' }: TurnBannerProps) {
  return (
    <div
      className={`turn-banner turn-banner--${tone} ${className}`.trim()}
      role="status"
      aria-live="polite"
    >
      <span className="turn-banner__dot" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
