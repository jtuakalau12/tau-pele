let wanted = false;
let lock = null;
let asking = false;

async function hold() {
  if (!wanted || lock || asking || !navigator.wakeLock || document.visibilityState !== "visible") return;
  asking = true;
  try {
    const next = await navigator.wakeLock.request("screen");
    next.addEventListener("release", () => {
      if (lock === next) lock = null;
    });
    if (wanted) lock = next;
    else next.release();
  } catch {
    /* Low battery mode can refuse. The next tap asks again. */
  } finally {
    asking = false;
  }
}

/** Stops the phone locking itself during a shared game, because the game runs on the host's phone. */
export function keepScreenOn(on) {
  wanted = on;
  if (on) {
    hold();
    return;
  }
  lock?.release();
  lock = null;
}

// Switching apps drops the lock, and some phones only grant it after a tap.
document.addEventListener("visibilitychange", hold);
document.addEventListener("pointerdown", hold);
