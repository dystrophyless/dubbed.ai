import { useSyncExternalStore } from "react";

/* true below the 1024px breakpoint, kept in sync on resize. For semantics only (heading levels, focus moves) —
 * what shows at which size is CSS. */
const PHONE = "(max-width: 1023.98px)";
const subscribe = (fn: () => void) => {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
};
export function usePhone() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);
}
export const isPhone = () => window.matchMedia(PHONE).matches;
