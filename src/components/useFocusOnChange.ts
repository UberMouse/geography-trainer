import { useEffect, useRef, type RefObject } from 'react';

/**
 * Move focus to the new question or the end heading when `step` or `over` changes: the button that
 * had focus has unmounted. Skipped when nothing changed, so the first mount (and StrictMode's
 * second effect run) leaves focus alone. Attach `questionRef` to the question's focusable element
 * and `endRef` to the end heading; a ref whose element is not mounted is null and nothing moves,
 * and nor does focus that is already inside the element.
 */
export function useFocusOnChange(
  step: number,
  over: boolean,
): { questionRef: RefObject<HTMLDivElement | null>; endRef: RefObject<HTMLHeadingElement | null> } {
  const questionRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLHeadingElement>(null);
  const lastSeen = useRef({ step, over });
  useEffect(() => {
    if (lastSeen.current.step === step && lastSeen.current.over === over) return;
    lastSeen.current = { step, over };
    const target = (over ? endRef : questionRef).current;
    // A name question's field took focus as it mounted (SES-18): keep it there.
    if (target?.contains(document.activeElement)) return;
    target?.focus();
  }, [step, over]);
  return { questionRef, endRef };
}
