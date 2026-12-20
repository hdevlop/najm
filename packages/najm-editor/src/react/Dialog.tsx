import { useEffect, useId, useRef, type ReactNode } from 'react';

/** A question over the page. Its keys are its own, not the document's; Escape is `onCancel`. */
export function Dialog({ title, alert = false, onCancel, children }: { title: string; alert?: boolean; onCancel: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const name = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element?.open) element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="ne-dialog" role={alert ? 'alertdialog' : undefined} aria-labelledby={name} onCancel={(event) => { event.preventDefault(); onCancel(); }} onKeyDown={(event) => event.stopPropagation()}>
      <p id={name}>{title}</p>
      {children}
    </dialog>
  );
}
