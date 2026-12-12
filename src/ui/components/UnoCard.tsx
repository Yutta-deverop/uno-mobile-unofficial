import { cardLabel, type Card } from '@/game';
import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

export type UnoCardSize = 'sm' | 'md' | 'lg';
export type UnoCardState = 'default' | 'playable' | 'disabled' | 'selected' | 'drawn';

export interface UnoCardProps {
  card: Card;
  size?: UnoCardSize;
  state?: UnoCardState;
  /** Provide to make the card interactive (hand). Omit for a static card. */
  onSelect?: () => void;
  /** Fired when the card is flicked upward (swipe-to-play). */
  onSwipeUp?: () => void;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  labelSuffix?: string;
}

const GLYPHS: Record<string, string> = {
  skip: '⊘',
  reverse: '⇄',
  draw2: '+2',
  wild: 'W',
  wild4: '+4',
};

function cardGlyph(card: Card): string {
  if (card.kind === 'number') return String(card.value ?? 0);
  return GLYPHS[card.kind] ?? '';
}

function cornerGlyph(card: Card): string {
  if (card.kind === 'number') return String(card.value ?? 0);
  return GLYPHS[card.kind] ?? '';
}

function accessibleLabel(
  card: Card,
  interactive: boolean,
  state: UnoCardState,
  suffix?: string,
  swipeable?: boolean,
): string {
  const base = cardLabel(card);
  if (suffix) return `${base}。${suffix}`;
  if (!interactive) return base;
  if (state === 'disabled') return `${base}。今は場に出せません`;
  if (state === 'selected') {
    return card.kind === 'wild' || card.kind === 'wild4'
      ? `${base}。選択中。色を選んで出します`
      : `${base}。選択中。もう一度押すと場に出します`;
  }
  const swipeHint = swipeable ? '上にスワイプしても出せます' : '';
  if (state === 'drawn') return `${base}。引いたカード。場に出せます${swipeHint ? `。${swipeHint}` : ''}`;
  return `${base}。場に出せます${swipeHint ? `。${swipeHint}` : ''}`;
}

/**
 * CSS-only UNO card. Colour face + tilted white ellipse + bold centre glyph +
 * corner indices; wilds use four-colour quadrants.
 */
export function UnoCard({
  card,
  size = 'md',
  state = 'default',
  onSelect,
  onSwipeUp,
  disabled = false,
  className = '',
  style,
  labelSuffix,
}: UnoCardProps) {
  const interactive = Boolean(onSelect) && !disabled;
  const swipeable = Boolean(onSwipeUp);
  const [dragOffset, setDragOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const suppressClickRef = useRef(false);
  const isWild = card.color === 'wild';
  const glyph = cardGlyph(card);
  const corner = cornerGlyph(card);
  const faceClass = isWild ? 'uno-card--wild' : `uno-card--${card.color}`;
  const classes = [
    'uno-card',
    `uno-card--${size}`,
    faceClass,
    `uno-card--${state}`,
    interactive ? 'uno-card--interactive' : '',
    swipeable ? 'uno-card--swipeable' : '',
    dragging ? 'uno-card--dragging' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onSelect) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect();
    }
  };

  /* ---- Swipe up to play ------------------------------------------------
     Vertical flicks are captured by this card (CSS touch-action: pan-x on
     hand cards lets horizontal hand scrolling win, verticals come to us).
     Releasing above the threshold plays the card; releasing below it
     springs the card back into the hand. */
  const SWIPE_MIN_DISTANCE = 56;
  const SWIPE_MIN_FLICK_DISTANCE = 28;
  const SWIPE_FLICK_VELOCITY = -0.45; // px/ms

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!onSelect || !onSwipeUp) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    startRef.current = { x: event.clientX, y: event.clientY, t: performance.now() };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = startRef.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!dragging) {
      if (dy < -10 && Math.abs(dy) > Math.abs(dx) * 1.4) {
        setDragging(true);
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // capture is a progressive enhancement
        }
      } else {
        return;
      }
    }
    setDragOffset(Math.max(dy, -110));
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    const start = startRef.current;
    startRef.current = null;
    setDragging(false);
    setDragOffset(0);
    if (!start || !commit || !onSwipeUp) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const elapsed = Math.max(1, performance.now() - start.t);
    const velocity = dy / elapsed;
    const vertical = Math.abs(dy) > Math.abs(dx) * 1.2;
    const flicked =
      vertical &&
      (dy <= -SWIPE_MIN_DISTANCE || (dy <= -SWIPE_MIN_FLICK_DISTANCE && velocity <= SWIPE_FLICK_VELOCITY));
    if (flicked) {
      suppressClickRef.current = true;
      onSwipeUp();
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => finishDrag(event, true);
  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => finishDrag(event, false);

  const onClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onSelect?.();
  };

  const mergedStyle: CSSProperties | undefined = dragging
    ? { ...style, transform: `translateY(${dragOffset}px) scale(1.05)` }
    : style;

  return (
    <div
      className={classes}
      style={mergedStyle}
      role={onSelect ? 'button' : 'img'}
      tabIndex={onSelect ? 0 : undefined}
      aria-disabled={onSelect ? disabled || undefined : undefined}
      aria-label={accessibleLabel(card, Boolean(onSelect), state, labelSuffix, swipeable)}
      aria-pressed={onSelect && state === 'selected' ? true : undefined}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <span className="uno-card__corner uno-card__corner--tl" aria-hidden="true">
        {corner}
      </span>
      <span className="uno-card__corner uno-card__corner--br" aria-hidden="true">
        {corner}
      </span>
      {isWild ? (
        <span className="uno-card__quadrants" aria-hidden="true">
          <span className="uno-card__quadrant uno-card__quadrant--red" />
          <span className="uno-card__quadrant uno-card__quadrant--blue" />
          <span className="uno-card__quadrant uno-card__quadrant--green" />
          <span className="uno-card__quadrant uno-card__quadrant--yellow" />
        </span>
      ) : null}
      <span className={`uno-card__oval ${isWild ? 'uno-card__oval--wild' : ''}`} aria-hidden="true">
        {card.kind === 'wild' ? (
          <span className="uno-card__dots">
            <span className="uno-card__dot uno-card__dot--red" />
            <span className="uno-card__dot uno-card__dot--blue" />
            <span className="uno-card__dot uno-card__dot--yellow" />
            <span className="uno-card__dot uno-card__dot--green" />
          </span>
        ) : (
          <span className={`uno-card__glyph ${card.kind === 'wild4' ? 'uno-card__glyph--wild4' : ''}`}>
            {card.kind === 'wild4' ? '+4' : glyph}
          </span>
        )}
      </span>
    </div>
  );
}
