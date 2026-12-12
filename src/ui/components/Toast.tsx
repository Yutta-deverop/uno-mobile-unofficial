import { useEffect, useRef } from 'react';

export interface ToastMessage {
  id: string;
  text: string;
  tone?: 'default' | 'success' | 'warning';
}

export interface ToastProps {
  message: ToastMessage | null;
  onDone: () => void;
  /** Auto-dismiss after 2.4s by default. */
  duration?: number;
}

/** Top-anchored, polite live region. Renders the host even when empty so
 * assistive tech keeps observing the region. */
export function Toast({ message, onDone, duration = 2400 }: ToastProps) {
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => onDoneRef.current(), duration);
    return () => window.clearTimeout(timer);
  }, [message, duration]);

  return (
    <div className="toast-host" aria-live="polite" aria-atomic="true">
      {message ? (
        <div key={message.id} className={`toast toast--${message.tone ?? 'default'}`}>
          {message.text}
        </div>
      ) : null}
    </div>
  );
}
