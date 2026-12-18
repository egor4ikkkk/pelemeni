(() => {
  const DOUBLE_TAP_WINDOW_MS = 400;
  const MAX_TAP_DURATION_MS = 350;
  const MAX_TAP_MOVEMENT_PX = 12;
  const MAX_DOUBLE_TAP_DISTANCE_PX = 48;
  const ARCADE_PLAYFIELD_SELECTOR = '#arcadePlayfield';
  // Pointer Events produce their own device-independent click from pointerup.
  // Canceling touchend does not cancel that PointerEvent click, so replay only
  // in legacy Touch Events browsers where cancellation suppresses compat clicks.
  const supportsPointerEvents = typeof window !== 'undefined' && 'PointerEvent' in window;

  let activeTouch = null;
  let previousTap = null;

  const findTouch = (touchList, identifier) =>
    Array.from(touchList || []).find(touch => touch.identifier === identifier) || null;

  const isSmallMovement = (touch, start) =>
    Math.hypot(touch.clientX - start.x, touch.clientY - start.y) <= MAX_TAP_MOVEMENT_PX;

  const replayClick = target => {
    // Keep the original target (including SVG paths) so delegated handlers see
    // the same event.target they would receive from a native click.
    if (typeof target.click === 'function') {
      target.click();
      return;
    }
    const MouseEventConstructor = target.ownerDocument?.defaultView?.MouseEvent;
    if (MouseEventConstructor) {
      target.dispatchEvent(new MouseEventConstructor('click', {
        bubbles: true,
        cancelable: true,
        view: target.ownerDocument.defaultView
      }));
    }
  };

  const preventZoom = event => {
    if (event.cancelable) event.preventDefault();
  };
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, preventZoom, { capture: true, passive: false });
  }

  document.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) {
      preventZoom(event);
      if (activeTouch) activeTouch.multiTouch = true;
      else activeTouch = { multiTouch: true };
      previousTap = null;
      return;
    }
    if (activeTouch?.multiTouch) return;
    const touch = event.changedTouches[0] || event.touches[0];
    activeTouch = {
      identifier: touch.identifier,
      target: event.target,
      arcadePlayfield: event.target.closest?.(ARCADE_PLAYFIELD_SELECTOR) || null,
      x: touch.clientX,
      y: touch.clientY,
      startedAt: performance.now(),
      moved: false,
      multiTouch: false
    };
  }, { capture: true, passive: false });

  document.addEventListener('touchmove', event => {
    if (event.touches.length > 1) preventZoom(event);
    if (!activeTouch) return;
    if (event.touches.length !== 1) {
      activeTouch.multiTouch = true;
      previousTap = null;
      return;
    }
    const touch = findTouch(event.changedTouches, activeTouch.identifier) || findTouch(event.touches, activeTouch.identifier);
    if (touch && !isSmallMovement(touch, activeTouch)) activeTouch.moved = true;
  }, { capture: true, passive: false });

  document.addEventListener('touchend', event => {
    if (!activeTouch) return;
    if (event.touches.length) {
      activeTouch.multiTouch = true;
      previousTap = null;
      return;
    }

    const tap = activeTouch;
    activeTouch = null;
    const touch = findTouch(event.changedTouches, tap.identifier);
    const duration = performance.now() - tap.startedAt;
    if (!touch || tap.multiTouch || tap.moved || duration > MAX_TAP_DURATION_MS || !tap.target?.isConnected) {
      previousTap = null;
      return;
    }

    const currentTap = {
      target: tap.target,
      arcadePlayfield: tap.arcadePlayfield,
      x: touch.clientX,
      y: touch.clientY,
      endedAt: performance.now()
    };
    const elapsed = currentTap.endedAt - (previousTap?.endedAt ?? -Infinity);
    const distance = previousTap ? Math.hypot(currentTap.x - previousTap.x, currentTap.y - previousTap.y) : Infinity;
    const sameArcadePlayfield = previousTap?.arcadePlayfield &&
      previousTap.arcadePlayfield === currentTap.arcadePlayfield;
    const previousButton = previousTap?.target.closest?.('button');
    const currentButton = currentTap.target.closest?.('button');
    if (supportsPointerEvents && !sameArcadePlayfield && currentButton && previousButton && previousButton !== currentButton) {
      previousTap = currentTap;
      return;
    }
    const closeEnough = sameArcadePlayfield || distance <= MAX_DOUBLE_TAP_DISTANCE_PX;
    if (previousTap && elapsed <= DOUBLE_TAP_WINDOW_MS && closeEnough && event.cancelable) {
      previousTap = null;
      event.preventDefault();
      if (!supportsPointerEvents) replayClick(currentTap.target);
      return;
    }
    previousTap = currentTap;
  }, { capture: true, passive: false });

  document.addEventListener('touchcancel', () => {
    activeTouch = null;
    previousTap = null;
  }, { capture: true, passive: true });
})();
