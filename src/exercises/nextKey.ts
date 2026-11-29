/** Where a Space or Enter keeps its own job: on a link, a button or a field. */
const OWN_KEYS = 'button, a[href], input, textarea, select, [contenteditable]';

/**
 * Whether `event` is the Space or Enter that means Next (EXR-C07): not a repeat, not with Ctrl,
 * Alt or Meta, and not aimed at an element that uses the key itself.
 */
export function isNextKey(event: {
  key: string;
  repeat: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  target: EventTarget | null;
}): boolean {
  if (event.key !== ' ' && event.key !== 'Enter') return false;
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return false;
  // Not `instanceof Element`: the unit specs run without a DOM.
  const target = event.target as { closest?: (selector: string) => unknown } | null;
  return !(typeof target?.closest === 'function' && target.closest(OWN_KEYS));
}

/**
 * Makes the keyup that ends the press of `key` do nothing: a native button clicks on Space's
 * keyup, so the Space that moved on must not press a button the next screen focused meanwhile.
 */
export function swallowKeyup(key: string) {
  const swallow = (event: KeyboardEvent) => {
    if (event.key !== key) return;
    document.removeEventListener('keyup', swallow, true);
    event.preventDefault();
  };
  document.addEventListener('keyup', swallow, true);
}
