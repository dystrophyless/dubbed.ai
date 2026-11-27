import { fail, ok, type AccountScope, type Outcome } from "../contracts";
import { normalizeProfileName } from "../rules/profile";
import { read, req, write, type AuthAccount, type AuthSession } from "./auth-db";

type ProfileAccount = AuthAccount & { displayName: string | null };
export type SavedProfile = { account: ProfileAccount; hasPhoto: boolean };
export type ProfileInput = { name: string; photo?: Blob | null };
type LegacyProfile = { google: { name: string } | null; displayName?: string | null };

/** Absence is a legacy record; explicit null is the user's cleared name. */
export function profileDisplayName(account: LegacyProfile): string | null {
  return account.displayName === undefined ? account.google?.name ?? null : account.displayName;
}

const activeStores = ["accounts", "sessions", "kv"] as const;

async function scopedActiveAccount(stores: Record<string, IDBObjectStore>, scope: AccountScope) {
  const id = await req(stores.kv!.get("current")) as string | undefined;
  if (!id) return null;
  const session = await req(stores.sessions!.get(id)) as AuthSession | undefined;
  if (!session || session.revokedAt !== null || session.accountId !== scope.accountId) return null;
  const account = await req(stores.accounts!.get(scope.accountId)) as AuthAccount | undefined;
  return account?.stage === "active" && account.id === scope.accountId ? { account, session } : null;
}

/** AuthPort integration supplies the existing auth failure switch and session change feed. */
export function createMockProfile(deps: {
  emit: (event: { kind: "session" }) => void;
  consumeFailure: () => boolean;
}) {
  return {
    // Storage errors deliberately reject: the UI must distinguish a failed read from no photo.
    async photo(scope: AccountScope): Promise<Blob | null> {
      return read([...activeStores, "photos"], async (stores) => {
        if (!await scopedActiveAccount(stores, scope)) return null;
        return (await req(stores.photos.get(scope.accountId)) as Blob | undefined) ?? null;
      });
    },

    async saveProfile(input: ProfileInput, scope: AccountScope): Promise<Outcome<SavedProfile, "invalid-name" | "storage">> {
      if (deps.consumeFailure()) return fail("storage");
      const normalized = normalizeProfileName(input.name);
      if (!normalized.ok) return normalized;
      // Capture the caller's values before any await; the photo is already cropped by the page.
      const { photo } = input;
      let result: Outcome<SavedProfile, "storage">;
      try {
        const current = await read([...activeStores], (stores) => scopedActiveAccount(stores, scope));
        if (!current) return fail("storage");
        result = await write([...activeStores, "photos"], async (stores) => {
          const live = await scopedActiveAccount(stores, scope);
          if (!live || live.session.id !== current.session.id) return fail("storage");
          const existing = await req(stores.photos.get(scope.accountId)) as Blob | undefined;
          const account: ProfileAccount = { ...live.account, displayName: normalized.value };
          stores.accounts.put(account);
          if (photo === null) stores.photos.delete(scope.accountId);
          else if (photo !== undefined) stores.photos.put(photo, scope.accountId);
          return ok({ account, hasPhoto: photo === undefined ? existing !== undefined : photo !== null });
        });
      } catch { return fail("storage"); }
      // The transaction helper resolves only after commit. Emission is outside its failure mapping.
      if (result.ok) deps.emit({ kind: "session" });
      return result;
    },
  };
}
