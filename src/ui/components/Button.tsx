import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

import { playSound, vibrate } from '../sound';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  full?: boolean;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    full = false,
    loading = false,
    icon,
    className = '',
    children,
    disabled,
    onClick,
    type = 'button',
    ...rest
  },
  ref,
) {
  const classes = [
    'btn',
    `btn--${variant}`,
    size === 'lg' ? 'btn--lg' : '',
    full ? 'btn--full' : '',
    loading ? 'btn--loading' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={(event) => {
        if (disabled || loading) return;
        playSound('click');
        vibrate(6);
        onClick?.(event);
      }}
    >
      {loading ? <span className="btn__spinner" aria-hidden="true" /> : icon}
      {children !== undefined && children !== null ? <span>{children}</span> : null}
    </button>
  );
});
