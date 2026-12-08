// A second activation can hit the new Buy button after a fast payment has already returned.
const REPEAT_WINDOW_MS = 500;

export function createPurchaseGuard(now = () => performance.now()) {
  let pending = false;
  let blockedUntil = -Infinity;
  return {
    tryStart() {
      if (pending || now() < blockedUntil) return false;
      pending = true;
      return true;
    },
    isPending: () => pending,
    finish(navigated: boolean) {
      if (navigated) blockedUntil = now() + REPEAT_WINDOW_MS;
      pending = false;
    },
  };
}
