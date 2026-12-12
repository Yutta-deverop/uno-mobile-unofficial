import { useRef, type KeyboardEvent } from 'react';

export interface SegmentOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

export interface SegmentedControlProps<T extends string | number> {
  label: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * 2–4 option segmented control with radiogroup semantics and roving arrow-key
 * navigation. Visual selection is a gold underline + bold label.
 */
export function SegmentedControl<T extends string | number>({
  label,
  options,
  value,
  onChange,
  className = '',
}: SegmentedControlProps<T>) {
  const groupRef = useRef<HTMLDivElement>(null);

  const move = (direction: 1 | -1) => {
    const index = options.findIndex((option) => option.value === value);
    const next = (index + direction + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    onChange(option.value);
    const buttons = groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons?.[next]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      onChange(options[0].value);
      groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      const last = options[options.length - 1];
      onChange(last.value);
      groupRef.current
        ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
        [options.length - 1]?.focus();
    }
  };

  return (
    <div
      ref={groupRef}
      className={`segmented ${className}`.trim()}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className="segmented__btn"
            onClick={() => onChange(option.value)}
          >
            <span className="segmented__label">{option.label}</span>
            {option.hint ? <span className="segmented__hint">{option.hint}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
