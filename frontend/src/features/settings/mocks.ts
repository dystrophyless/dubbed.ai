import type { CardInfo } from "./views/parts";
import type { SectionId } from "./views/parts";

/* Demo data for Settings (the template and the 005 prototype). Never a real person's email. */

export const DEMO_ACCOUNT = {
  name: "Alex Morgan",
  email: "alex.morgan@example.com",
  /** the account's createdAt — "Member since" */
  createdAt: new Date(2026, 10, 2).getTime(),
  credits: 1046,
};

export const DEMO_DEVICES = [
  { value: "default", label: "Default — MacBook Air Microphone" },
  { value: "usb", label: "USB Audio (Blue Yeti)" },
  { value: "headset", label: "AirPods Pro" },
];
export const SAVED_DEVICE = "usb";
export const SAVED_MIC_LABEL = "USB Audio (Blue Yeti)";

export const DEMO_SUMMARIES = {
  plain: { projects: 4, credits: 1046, preparing: 0 },
  preparing: { projects: 4, credits: 1046, preparing: 1 },
};

export const DEMO_CARDS: CardInfo[] = [
  { id: "c1", brand: "Visa", last4: "4242", exp: "08/28", added: 3 },
  { id: "c2", brand: "Mastercard", last4: "4444", exp: "11/27", added: 2 },
  { id: "c3", brand: "Visa", last4: "0069", exp: "03/24", expired: true, added: 1 },
];
export const MORE_CARDS: CardInfo[] = [
  { id: "c4", brand: "Mastercard", last4: "5100", exp: "05/29", added: 5 },
  { id: "c5", brand: "Visa", last4: "1881", exp: "01/30", added: 4 },
];

/** the demo cards the provider's page offers (valid Visa, valid Mastercard, expired, declined when charged) */
export const PROVIDER_CARDS = [
  { value: "4242", brand: "Visa", last4: "4242", exp: "08/28" },
  { value: "4444", brand: "Mastercard", last4: "4444", exp: "11/27" },
  { value: "0069", brand: "Visa", last4: "0069", exp: "03/24", expired: true },
  { value: "0002", brand: "Visa", last4: "0002", exp: "12/29", declines: true },
];

/** The one state vocabulary of Settings: the template route and the prototype share it. */
export const PAGE_STATES = ["default", "loading", "error"] as const;
export const PROFILE_STATES = ["profile-changed", "profile-saving", "profile-file-error", "profile-save-error", "profile-empty", "profile-google"] as const;
export const ACCOUNT_STATES = [
  "account-google",
  "account-password", "account-password-errors", "account-password-submitting", "account-password-service-error", "account-password-done",
  "account-set", "account-set-errors", "account-set-submitting", "account-set-done",
  "account-delete", "account-delete-preparing", "account-delete-loading", "account-delete-summary-error", "account-delete-deleting", "account-delete-service-error",
] as const;
export const PAYMENT_STATES = [
  "payment-empty", "payment-remove", "payment-remove-default", "payment-sheet", "payment-limit", "payment-provider", "payment-added", "payment-cancelled", "payment-failed",
] as const;
export const MIC_STATES = [
  "microphone-idle-default", "microphone-devices", "microphone-sheet", "microphone-asking", "microphone-testing", "microphone-heard", "microphone-silent",
  "microphone-blocked", "microphone-none", "microphone-saved-missing",
] as const;
export const SETTINGS_STATES = [...PAGE_STATES, ...PROFILE_STATES, ...ACCOUNT_STATES, ...PAYMENT_STATES, ...MIC_STATES] as const;
export type SettingsState = (typeof SETTINGS_STATES)[number];

export const STATES_OF: Record<SectionId, readonly string[]> = {
  profile: [...PAGE_STATES, ...PROFILE_STATES],
  account: ["default", "loading", "error", ...ACCOUNT_STATES],
  payment: ["default", "loading", "error", ...PAYMENT_STATES],
  microphone: ["default", "loading", "error", ...MIC_STATES],
};

export function sectionOf(state: string, sub: string | undefined): SectionId | null {
  const prefix = state.split("-")[0] as SectionId;
  if ((["profile", "account", "payment", "microphone"] as string[]).includes(prefix)) return prefix;
  return (["profile", "account", "payment", "microphone"] as string[]).includes(sub ?? "") ? (sub as SectionId) : null;
}
