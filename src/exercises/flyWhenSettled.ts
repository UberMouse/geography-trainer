/**
 * Runs `fly` once, at a moment when no pointer is down and the globe is still (EXR-C03): `afterPress`
 * waits out a press, `whenStill` waits out a movement and its glide. A press that comes during the
 * second wait (`pressed()` once it ends) makes it wait again. Returns a function that cancels
 * whatever it waits on.
 */
export function flyWhenSettled({
  afterPress,
  whenStill,
  pressed,
  fly,
}: {
  afterPress: (fn: () => void) => () => void;
  whenStill: (fn: () => void) => () => void;
  pressed: () => boolean;
  fly: () => void;
}): () => void {
  let cancelPress = () => {};
  let cancelStill = () => {};
  const wait = () => {
    // Apart: afterPress may run its callback before it returns.
    cancelPress = afterPress(() => {
      cancelStill = whenStill(() => {
        if (pressed()) wait();
        else fly();
      });
    });
  };
  wait();
  return () => {
    cancelPress();
    cancelStill();
  };
}
