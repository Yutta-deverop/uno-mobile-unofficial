import { X } from '@phosphor-icons/react';
import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useDialogFocus } from '../useFocusTrap';
import { IconButton } from './IconButton';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  /** Hide the close button (e.g. a required decision). */
  closable?: boolean;
}

/** Centered dialog: role=dialog, aria-modal, focus trap, Esc, focus restore. */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  closable = true,
}: ModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useDialogFocus(open, closable ? onClose : () => {}, panelRef);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="modal-root">
      <div
        className="modal__scrim"
        aria-hidden="true"
        onClick={closable ? onClose : undefined}
      />
      <div
        ref={panelRef}
        className="modal__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        {(title || closable) && (
          <div className="modal__head">
            <div>
              {title ? (
                <h2 id={titleId} className="modal__title">
                  {title}
                </h2>
              ) : null}
            </div>
            {closable ? (
              <IconButton label="閉じる" onClick={onClose} className="modal__close">
                <X size={20} weight="bold" aria-hidden="true" />
              </IconButton>
            ) : null}
          </div>
        )}
        {description ? (
          <p id={descriptionId} className="modal__desc">
            {description}
          </p>
        ) : null}
        {children ? <div className="modal__body">{children}</div> : null}
        {footer ? <div className="modal__footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
