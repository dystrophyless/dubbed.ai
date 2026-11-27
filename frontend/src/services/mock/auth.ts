import { fail, ok, type AccountScope, type AuthPort, type CodeSent, type ProjectState, type Session } from "../contracts";
import { forgetMicrophone } from "../media/mic-preference";
import { CODE_TTL_MS, RESEND_MS, MAX_CODE_ATTEMPTS, MAX_SIGNIN_WRONG, LOCK_MS, RESET_TICKET_MS, isEmail, isPassword, normaliseEmail } from "../rules/auth";
import { withAccountDataLock } from "./account-data-lock";
import { createMockProfile, profileDisplayName } from "./profile";
import { emailFingerprint, hashPassword, checkPassword, read, req, write, type AuthAccount, type AuthSession, type EmailCode, type ResetTicket, type SignInThrottle } from "./auth-db";
import { deleteDataDb, emit, read as readData, seedForActivation } from "./db";

const storage = async () => ({ ok: false as const, error: "storage" as const });
const toSession = (account: AuthAccount, hasPhoto = false): Session => ({ accountId: account.id, email: account.email, stage: account.stage,
  hasPassword: account.passwordHash !== null, googleName: account.google?.name ?? null,
  displayName: profileDisplayName(account), hasPhoto, createdAt: account.createdAt });

async function storedSession(account: AuthAccount, stores: Record<string, IDBObjectStore>) {
  const photo = await req(stores.photos!.get(account.id));
  return toSession(account, photo !== undefined);
}

async function activeSessionRecord(s: Record<string, IDBObjectStore>): Promise<AuthSession | null> {
  const id = await req(s.kv!.get("current")) as string | undefined;
  if (!id) return null;
  const session = await req(s.sessions!.get(id)) as AuthSession | undefined;
  return session?.revokedAt === null ? session : null;
}

async function sessionAccount(s: Record<string, IDBObjectStore>) {
  const session = await activeSessionRecord(s);
  if (!session) return null;
  const account = await req(s.accounts!.get(session.accountId)) as AuthAccount | undefined;
  return account ? { account, session } : null;
}

async function pendingAccount(s: Record<string, IDBObjectStore>): Promise<AuthAccount | null> {
  return (await sessionAccount(s))?.account ?? null;
}

async function scopedActiveAccount(s: Record<string, IDBObjectStore>, scope: AccountScope) {
  const live = await sessionAccount(s);
  return live?.account.stage === "active" && live.account.id === scope.accountId ? live : null;
}

const activeStores: ("accounts" | "sessions" | "kv")[] = ["accounts", "sessions", "kv"];

function newCode(accountId: string, previous?: string): EmailCode {
  let code: string;
  do {
    // Rejection sampling avoids modulo bias while keeping leading zeroes.
    let digits = "";
    while (digits.length < 6) {
      for (const byte of crypto.getRandomValues(new Uint8Array(12))) {
        if (byte < 250 && digits.length < 6) digits += String(byte % 10);
      }
    }
    code = digits;
  } while (code === previous);
  const sentAt = Date.now();
  return { accountId, purpose: "verify", code, sentAt, expiresAt: sentAt + CODE_TTL_MS, wrongAttempts: 0 };
}
const sent = (email: string, code: EmailCode): CodeSent => ({ email, resendAt: code.sentAt + RESEND_MS, expiresAt: code.expiresAt });

export function createMockAuth(flags: { failAuth: boolean; googleFail: boolean } = { failAuth: false, googleFail: false }): AuthPort {
  const consumeFailure = () => { const fail = flags.failAuth; flags.failAuth = false; return fail; };
  const profile = createMockProfile({ emit, consumeFailure });
  const updatePassword = async <E extends "no-password" | "already-set">(
    next: string, scope: AccountScope, replace: boolean, mismatch: E,
  ) => {
    if (consumeFailure()) return fail("storage");
    try {
      const current = await read(activeStores, (s) => scopedActiveAccount(s, scope));
      if (!current) return fail("storage");
      if (!isPassword(next)) return fail("weak-password");
      const passwordHash = await hashPassword(next);
      const result = await write([...activeStores, "photos"], async (s) => {
        const live = await scopedActiveAccount(s, scope);
        if (!live || live.session.id !== current.session.id) return fail("storage");
        const { account, session } = live;
        if (Boolean(account.passwordHash) !== replace) return fail(mismatch);
        if (!replace && !account.google) return fail("storage");
        if (replace) {
          const revokedAt = Date.now();
          const sessions = await req(s.sessions.getAll()) as AuthSession[];
          for (const other of sessions) {
            if (other.accountId === account.id && other.id !== session.id && other.revokedAt === null) {
              s.sessions.put({ ...other, revokedAt });
            }
          }
        }
        const updated = { ...account, passwordHash };
        s.accounts.put(updated);
        return ok(await storedSession(updated, s));
      });
      if (result.ok) emit({ kind: "session" });
      return result;
    } catch { return fail("storage"); }
  };
  const sendReset = async (email: string) => {
    try {
      return await write(["accounts", "codes", "throttle"], async (s) => {
        const now = Date.now();
        const throttle = await req(s.throttle.get(email)) as SignInThrottle | undefined;
        if (throttle?.resetSentAt !== undefined && now < throttle.resetSentAt + RESEND_MS) {
          return { ok: false as const, error: "too-soon" as const, until: throttle.resetSentAt + RESEND_MS };
        }
        s.throttle.put({ wrong: 0, lockedUntil: null, ...throttle, resetSentAt: now } satisfies SignInThrottle, email);
        const account = await req(s.accounts.index("email").get(email)) as AuthAccount | undefined;
        if (account) {
          const old = await req(s.codes.get([account.id, "reset"])) as EmailCode | undefined;
          s.codes.put({ ...newCode(account.id, old?.code), purpose: "reset", sentAt: now, expiresAt: now + CODE_TTL_MS });
        }
        return { ok: true as const, value: { email, resendAt: now + RESEND_MS, expiresAt: now + CODE_TTL_MS } };
      });
    } catch { return storage(); }
  };
  return {
    photo: profile.photo,
    async saveProfile(input, scope) {
      const result = await profile.saveProfile(input, scope);
      return result.ok ? ok(toSession(result.value.account, result.value.hasPhoto)) : result;
    },
    changePassword: ({ next }, scope) => updatePassword(next, scope, true, "no-password"),
    setPassword: ({ next }, scope) => updatePassword(next, scope, false, "already-set"),
    async accountSummary(scope) {
      if (consumeFailure()) return storage();
      try {
        return await readData(["kv", "projects"], async (s) => {
          const [account, projects] = await Promise.all([
            req(s.kv.get("account")) as Promise<{ balance: number } | undefined>,
            req(s.projects.getAll()) as Promise<{ state: ProjectState; reserved: number }[]>,
          ]);
          if (!account) return fail("storage");
          return ok({
            projects: projects.length,
            credits: account.balance + projects.reduce((sum, project) => sum + project.reserved, 0),
            preparing: projects.filter(({ state }) => state === "queued" || state === "preparing").length,
          });
        }, scope);
      } catch { return storage(); }
    },
    async deleteAccount(scope) {
      if (consumeFailure()) return storage();
      let removed: AuthAccount | null;
      try {
        const current = await read(activeStores, (s) => scopedActiveAccount(s, scope));
        if (!current) return storage();
        const fingerprint = current.account.welcome === false ? null : await emailFingerprint(current.account.email);
        removed = await withAccountDataLock(scope.accountId, async () => {
          const committed = await write([...activeStores, "codes", "throttle", "welcomed", "photos"], async (s) => {
            const live = await scopedActiveAccount(s, scope);
            if (!live || live.session.id !== current.session.id || live.account.email !== current.account.email) return null;
            const { account } = live;
            const sessions = await req(s.sessions.getAll()) as AuthSession[];
            for (const session of sessions) {
              if (session.accountId === account.id) s.sessions.delete(session.id);
            }
            for (const key of await req(s.codes.getAllKeys())) {
              if (Array.isArray(key) && key[0] === account.id) s.codes.delete(key);
            }
            s.throttle.delete(account.email);
            s.photos.delete(account.id);
            s.kv.delete("current");
            s.accounts.delete(account.id);
            if (fingerprint && account.welcome !== false) s.welcomed.put({ at: Date.now() }, fingerprint);
            return account;
          });
          if (committed) {
            forgetMicrophone(committed.id);
            emit({ kind: "session", accountDeletion: scope });
          }
          return committed;
        });
      } catch { return storage(); }
      if (!removed) return storage();

      // Registry commit ends access, even if another tab or a browser fault delays physical cleanup.
      await deleteDataDb(removed.dataDb).catch(() => undefined);
      return ok(null);
    },
    async session(): Promise<Session | null> {
      return read([...activeStores, "photos"], async (stores) => {
        const current = await sessionAccount(stores);
        return current ? storedSession(current.account, stores) : null;
      });
    },
    async signOut() {
      await write(["kv", "sessions"], async (s) => {
        const id = await req(s.kv.get("current")) as string | undefined;
        if (id) {
          const session = await req(s.sessions.get(id)) as AuthSession | undefined;
          if (session && session.revokedAt === null) s.sessions.put({ ...session, revokedAt: Date.now() });
        }
        s.kv.delete("current");
      });
      emit({ kind: "session" });
    },
    async signUp({ email, password }) {
      if (consumeFailure()) return storage();
      email = normaliseEmail(email);
      if (!isEmail(email)) return { ok: false, error: "invalid-email" };
      if (!isPassword(password)) return { ok: false, error: "weak-password" };
      try {
        const [passwordHash, fingerprint] = await Promise.all([hashPassword(password), emailFingerprint(email)]);
        const result = await write(["accounts", "sessions", "kv", "codes", "welcomed", "photos"], async (s) => {
          if (await req(s.accounts.index("email").get(email))) return { ok: false as const, error: "email-taken" as const };
          const id = crypto.randomUUID();
          const welcome = !(await req(s.welcomed.get(fingerprint)));
          const account: AuthAccount = { id, email, passwordHash, google: null, displayName: null, stage: "verify", welcome, createdAt: Date.now(), activatedAt: null, dataDb: `dubbed-mock-${id}` };
          const session: AuthSession = { id: crypto.randomUUID(), accountId: id, createdAt: Date.now(), revokedAt: null };
          const code = newCode(id);
          s.accounts.put(account);
          s.sessions.put(session);
          s.kv.put(session.id, "current");
          s.codes.put(code);
          return { ok: true as const, value: sent(email, code) };
        });
        if (result.ok) emit({ kind: "session" });
        return result;
      } catch { return storage(); }
    },
    async changeEmail(email) {
      if (consumeFailure()) return storage();
      email = normaliseEmail(email);
      if (!isEmail(email)) return { ok: false, error: "invalid-email" };
      try {
        const fingerprint = await emailFingerprint(email);
        const result = await write(["accounts", "sessions", "kv", "codes", "welcomed", "photos"], async (s) => {
          const account = await pendingAccount(s);
          if (!account || account.stage !== "verify") return { ok: false as const, error: "storage" as const };
          if (await req(s.accounts.index("email").get(email))) return { ok: false as const, error: "email-taken" as const };
          const old = await req(s.codes.get([account.id, "verify"])) as EmailCode | undefined;
          const code = newCode(account.id, old?.code);
          s.accounts.put({ ...account, email, welcome: !(await req(s.welcomed.get(fingerprint))) });
          s.codes.put(code);
          return { ok: true as const, value: sent(email, code) };
        });
        if (result.ok) emit({ kind: "session" });
        return result;
      } catch { return storage(); }
    },
    async resendCode(purpose, email) {
      if (consumeFailure()) return storage();
      if (purpose === "reset") {
        if (!email || !isEmail(normaliseEmail(email))) return storage();
        return sendReset(normaliseEmail(email));
      }
      try {
        return await write(["accounts", "sessions", "kv", "codes", "photos"], async (s) => {
          const account = await pendingAccount(s);
          if (!account || account.stage !== "verify") return { ok: false as const, error: "storage" as const };
          const old = await req(s.codes.get([account.id, purpose])) as EmailCode | undefined;
          if (old && Date.now() < old.sentAt + RESEND_MS) return { ok: false as const, error: "too-soon" as const, until: old.sentAt + RESEND_MS };
          const code = newCode(account.id, old?.code);
          s.codes.put(code);
          return { ok: true as const, value: sent(account.email, code) };
        });
      } catch { return storage(); }
    },
    async verifyEmail(code) {
      if (consumeFailure()) return storage();
      try {
        const result = await write(["accounts", "sessions", "kv", "codes", "photos"], async (s) => {
          const account = await pendingAccount(s);
          if (!account || account.stage !== "verify") return { ok: false as const, error: "storage" as const };
          const record = await req(s.codes.get([account.id, "verify"])) as EmailCode | undefined;
          if (!record) return { ok: false as const, error: "expired" as const };
          if (record.wrongAttempts >= MAX_CODE_ATTEMPTS) return { ok: false as const, error: "attempts" as const };
          if (Date.now() >= record.expiresAt) return { ok: false as const, error: "expired" as const };
          if (code !== record.code) {
            const wrongAttempts = record.wrongAttempts + 1;
            s.codes.put({ ...record, wrongAttempts });
            return wrongAttempts >= MAX_CODE_ATTEMPTS
              ? { ok: false as const, error: "attempts" as const }
              : { ok: false as const, error: "wrong-code" as const, attemptsLeft: MAX_CODE_ATTEMPTS - wrongAttempts };
          }
          const next: AuthAccount = { ...account, stage: "microphone" };
          s.accounts.put(next);
          s.codes.delete([account.id, "verify"]);
          return { ok: true as const, value: await storedSession(next, s) };
        });
        if (result.ok) emit({ kind: "session" });
        return result;
      } catch { return storage(); }
    },
    async completeMicrophone() {
      if (consumeFailure()) return storage();
      try {
        const current = await read([...activeStores, "photos"], async (s) => {
          const live = await sessionAccount(s);
          return live ? { ...live, hasPhoto: (await req(s.photos.get(live.account.id))) !== undefined } : null;
        });
        if (!current) return storage();
        if (current.account.stage !== "microphone") return ok({ ...toSession(current.account, current.hasPhoto), welcomeCredits: 0 });
        const grant = await seedForActivation(current.account);
        const result = await write([...activeStores, "photos"], async (s) => {
          const live = await sessionAccount(s);
          if (!live || live.session.id !== current.session.id || live.account.id !== current.account.id) return null;
          const { account } = live;
          const hasPhoto = (await req(s.photos.get(account.id))) !== undefined;
          if (account.stage !== "microphone") return { account, activated: false, hasPhoto };
          const next: AuthAccount = { ...account, stage: "active", activatedAt: Date.now() };
          s.accounts.put(next);
          return { account: next, activated: true, hasPhoto };
        });
        if (!result) return storage();
        if (result.activated) emit({ kind: "session" });
        const welcomeCredits = result.activated ? grant : 0;
        return { ok: true, value: { ...toSession(result.account, result.hasPhoto), welcomeCredits } };
      } catch { return storage(); }
    },
    async signIn({ email, password }) {
      if (consumeFailure()) return storage();
      email = normaliseEmail(email);
      try {
        const candidate = await read(["accounts"], (s) => req(s.accounts.index("email").get(email))) as AuthAccount | undefined;
        // Web Crypto must finish outside the IndexedDB write transaction.
        const matches = candidate ? await checkPassword(password, candidate.passwordHash) : false;
        const result = await write(["accounts", "throttle", "sessions", "kv", "photos"], async (s) => {
          const now = Date.now();
          const throttle = await req(s.throttle.get(email)) as SignInThrottle | undefined;
          if (throttle?.lockedUntil && now < throttle.lockedUntil) return { ok: false as const, error: "locked" as const, until: throttle.lockedUntil };
          const account = await req(s.accounts.index("email").get(email)) as AuthAccount | undefined;
          if (account && !account.passwordHash) return { ok: false as const, error: "google-only" as const };
          if (!account || !matches || account.id !== candidate?.id || account.passwordHash?.hash !== candidate.passwordHash?.hash || account.passwordHash?.salt !== candidate.passwordHash?.salt) {
            const wrong = (throttle?.lockedUntil ? 0 : throttle?.wrong ?? 0) + 1;
            const lockedUntil = wrong >= MAX_SIGNIN_WRONG ? now + LOCK_MS : null;
            s.throttle.put({ ...throttle, wrong, lockedUntil } satisfies SignInThrottle, email);
            return lockedUntil === null
              ? { ok: false as const, error: "wrong-credentials" as const }
              : { ok: false as const, error: "locked" as const, until: lockedUntil };
          }
          const session: AuthSession = { id: crypto.randomUUID(), accountId: account.id, createdAt: now, revokedAt: null };
          if (throttle?.resetSentAt !== undefined) s.throttle.put({ wrong: 0, lockedUntil: null, resetSentAt: throttle.resetSentAt } satisfies SignInThrottle, email);
          else s.throttle.delete(email);
          s.sessions.put(session);
          s.kv.put(session.id, "current");
          return { ok: true as const, value: await storedSession(account, s) };
        });
        if (result.ok) emit({ kind: "session" });
        return result;
      } catch { return storage(); }
    },
    async google({ email, name }) {
      if (consumeFailure()) return storage();
      if (flags.googleFail) { flags.googleFail = false; return { ok: false, error: "failed" }; }
      email = normaliseEmail(email);
      try {
        const fingerprint = await emailFingerprint(email);
        const result = await write(["accounts", "sessions", "kv", "codes", "welcomed", "photos"], async (s) => {
          const existing = await req(s.accounts.index("email").get(email)) as AuthAccount | undefined;
          const id = existing?.id ?? crypto.randomUUID();
          const account: AuthAccount = existing ? { ...existing, google: { name }, stage: existing.stage === "verify" ? "microphone" : existing.stage } : {
            id, email, passwordHash: null, google: { name }, displayName: name, stage: "microphone", welcome: !(await req(s.welcomed.get(fingerprint))),
            createdAt: Date.now(), activatedAt: null, dataDb: `dubbed-mock-${id}`,
          };
          const session: AuthSession = { id: crypto.randomUUID(), accountId: id, createdAt: Date.now(), revokedAt: null };
          s.accounts.put(account);
          if (existing?.stage === "verify") s.codes.delete([id, "verify"]);
          s.sessions.put(session);
          s.kv.put(session.id, "current");
          return { ok: true as const, value: await storedSession(account, s) };
        });
        emit({ kind: "session" });
        return result;
      } catch { return storage(); }
    },
    async startReset(email) {
      if (consumeFailure()) return storage();
      email = normaliseEmail(email);
      if (!isEmail(email)) return { ok: false, error: "invalid-email" };
      return sendReset(email);
    },
    async checkResetCode({ email, code }) {
      if (consumeFailure()) return storage();
      email = normaliseEmail(email);
      try {
        return await write(["accounts", "codes"], async (s) => {
          const account = await req(s.accounts.index("email").get(email)) as AuthAccount | undefined;
          const record = account ? await req(s.codes.get([account.id, "reset"])) as EmailCode | undefined : undefined;
          if (!record) return { ok: false as const, error: "expired" as const };
          if (record.wrongAttempts >= MAX_CODE_ATTEMPTS) return { ok: false as const, error: "attempts" as const };
          if (Date.now() >= record.expiresAt) return { ok: false as const, error: "expired" as const };
          if (record.code !== code) {
            const wrongAttempts = record.wrongAttempts + 1;
            s.codes.put({ ...record, wrongAttempts });
            return wrongAttempts >= MAX_CODE_ATTEMPTS
              ? { ok: false as const, error: "attempts" as const }
              : { ok: false as const, error: "wrong-code" as const, attemptsLeft: MAX_CODE_ATTEMPTS - wrongAttempts };
          }
          const ticket = crypto.randomUUID();
          const expiresAt = Date.now() + RESET_TICKET_MS;
          s.codes.delete([record.accountId, "reset"]);
          s.codes.put({ accountId: record.accountId, purpose: "reset-ticket", ticket, expiresAt } satisfies ResetTicket);
          return { ok: true as const, value: { ticket, expiresAt } };
        });
      } catch { return storage(); }
    },
    async finishReset({ ticket, password }) {
      if (consumeFailure()) return storage();
      try {
        // Hash outside the transaction; ticket validity is checked atomically before changing anything.
        const passwordHash = isPassword(password) ? await hashPassword(password) : null;
        const result = await write(["accounts", "codes", "sessions", "kv", "photos"], async (s) => {
          const records = await req(s.codes.getAll()) as (EmailCode | ResetTicket)[];
          const record = records.find((entry): entry is ResetTicket => entry.purpose === "reset-ticket" && entry.ticket === ticket);
          if (!record || Date.now() >= record.expiresAt) return { ok: false as const, error: "expired" as const };
          const account = await req(s.accounts.get(record.accountId)) as AuthAccount | undefined;
          if (!account) return { ok: false as const, error: "expired" as const };
          if (!passwordHash) return { ok: false as const, error: "weak-password" as const };
          const now = Date.now();
          const next: AuthAccount = { ...account, passwordHash, stage: account.stage === "verify" ? "microphone" : account.stage };
          const sessions = await req(s.sessions.getAll()) as AuthSession[];
          for (const session of sessions) {
            if (session.accountId === account.id && session.revokedAt === null) s.sessions.put({ ...session, revokedAt: now });
          }
          const session: AuthSession = { id: crypto.randomUUID(), accountId: account.id, createdAt: now, revokedAt: null };
          s.accounts.put(next);
          s.codes.delete([account.id, "reset-ticket"]);
          s.sessions.put(session);
          s.kv.put(session.id, "current");
          return { ok: true as const, value: await storedSession(next, s) };
        });
        if (result.ok) emit({ kind: "session" });
        return result;
      } catch { return storage(); }
    },
  };
}
