import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

import { playSound, vibrate } from '../sound';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Required accessible name — icon-only buttons always need one. */
  label: string;
  children: ReactNode;
  tone?: 'default' | 'accent' | 'danger';
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, children, tone = 'default', className = '', onClick, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={`icon-btn icon-btn--${tone} ${className}`.trim()}
      aria-label={label}
      title={label}
      onClick={(event) => {
        if (rest.disabled) return;
        playSound('click');
        vibrate(6);
        onClick?.(event);
      }}
    >
      {children}
    </button>
  );
});
