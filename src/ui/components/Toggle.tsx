import { useId } from 'react';

import { playSound, vibrate } from '../sound';

export interface ToggleProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** Switch with 48×28 visuals and a ≥44px tap target. */
export function Toggle({ label, description, checked, onChange, disabled = false }: ToggleProps) {
  const id = useId();
  const descriptionId = description ? `${id}-desc` : undefined;
  return (
    <div className="toggle-row">
      <div className="toggle-row__text">
        <span className="toggle-row__label" id={`${id}-label`}>
          {label}
        </span>
        {description ? (
          <span className="toggle-row__desc" id={descriptionId}>
            {description}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        className="switch"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={descriptionId}
        disabled={disabled}
        onClick={() => {
          playSound('click');
          vibrate(6);
          onChange(!checked);
        }}
      >
        <span className="switch__knob" aria-hidden="true" />
      </button>
    </div>
  );
}
