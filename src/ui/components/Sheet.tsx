import { X } from '@phosphor-icons/react';
import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useDialogFocus } from '../useFocusTrap';
import { IconButton } from './IconButton';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  /** When false, scrim/Esc cannot dismiss (used for required color choice). */
  dismissible?: boolean;
  footer?: ReactNode;
}

/**
 * Bottom sheet with scrim, drag handle, Esc/scrim close, focus trap and focus
 * restoration. Rendered in a portal so table transforms cannot clip it.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  dismissible = true,
  footer,
}: SheetProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useDialogFocus(open, dismissible ? onClose : () => {}, panelRef);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="sheet-root">
      <div
        className="sheet__scrim"
        aria-hidden="true"
        onClick={dismissible ? onClose : undefined}
      />
      <div
        ref={panelRef}
        className="sheet__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <div className="sheet__handle" aria-hidden="true" />
        {(title || dismissible) && (
          <div className="sheet__head">
            <div>
              {title ? (
                <h2 id={titleId} className="sheet__title">
                  {title}
                </h2>
              ) : null}
              {description ? (
                <p id={descriptionId} className="sheet__desc">
                  {description}
                </p>
              ) : null}
            </div>
            {dismissible ? (
              <IconButton label="閉じる" onClick={onClose} className="sheet__close">
                <X size={20} weight="bold" aria-hidden="true" />
              </IconButton>
            ) : null}
          </div>
        )}
        <div className="sheet__body">{children}</div>
        {footer ? <div className="sheet__footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
