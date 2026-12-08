import { expect, it } from "vitest";
import { createPurchaseGuard } from "./purchase-guard";

it("blocks a second Buy both during a slow purchase and on the newly mounted result", () => {
  let time = 0;
  const guard = createPurchaseGuard(() => time);
  expect(guard.tryStart()).toBe(true);
  expect(guard.isPending()).toBe(true);
  time = 2_000;
  expect(guard.tryStart()).toBe(false);

  guard.finish(true);
  expect(guard.isPending()).toBe(false);
  time = 2_499;
  expect(guard.tryStart()).toBe(false);
  time = 2_500;
  expect(guard.tryStart()).toBe(true);
});

it("allows a retry after a failed start or abandoned route without sharing the lock with another account", () => {
  const guard = createPurchaseGuard(() => 0);
  const anotherAccount = createPurchaseGuard(() => 0);
  expect(guard.tryStart()).toBe(true);
  expect(anotherAccount.tryStart()).toBe(true);
  guard.finish(false);
  expect(guard.tryStart()).toBe(true);
});
