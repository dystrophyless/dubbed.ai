/*
 * The mock adapter: the whole "server" in the browser (plan.md, research R2–R6). State lives in IndexedDB; preparation
 * is derived from server-like timestamps on every read and materialised (with its money effects) in one transaction;
 * the result is rendered by the tab that has the app open (one renderer per version via a Web Lock).
 */

import {
  fail,
  ok,
  projectId,
  type Account,
  type DemoSettings,
  type FileFormat,
  type HistoryRow,
  type PrepStep,
  type Project,
  type ProjectId,
  type ProjectState,
  type ProjectSummary,
  type ResultVersion,
  type Section,
  type Services,
  type Take,
  type Turn,
  type VideoInfo,
} from "../contracts";
import { runAfter, runAmount } from "../rules/credits";
import { cancel as cancelMoney, cancelCharge, refund, reserve, settle } from "../rules/money";
import { prepStatus, turnsFoundAt, type PrepRun } from "../rules/lifecycle";
import { defaultSection, isAcceptedFile, isValidSection, MAX_FILE_BYTES, MAX_VIDEO_MS, MIN_SECTION_MS, nameFromFile, priceOf } from "../rules/pricing";
import { canReplaceVideo, FREE_SLOT_LIMIT, isSlotLimit } from "../rules/slots";
import { planTurns, turnCount } from "../rules/turns";
import { captureFixedWindow, decodeAudio, MicrophoneError, probeVideo, waveformRange } from "../media/browser-media";
import { tryAcquire, whenFree } from "../media/capture-lock";
import { loadMicrophone } from "../media/mic-preference";
import { recordableFormat, renderMix } from "../media/mixer";
import * as db from "./db";
import { withAccountDataLock } from "./account-data-lock";
import { credits } from "./credits";
import { createMockCards } from "./cards";
import { createMockAuth } from "./auth";
import * as authDb from "./auth-db";
import { normaliseEmail } from "../rules/auth";

/* ---------- stored shapes ---------- */

type StoredState = Exclude<ProjectState, "queued">; // queued is derived from the run
type ProjectRecord = {
  id: ProjectId;
  name: string;
  video: VideoInfo;
  section: Section;
  state: StoredState;
  run: PrepRun | null;
  runId: string | null;
  failedAtStep: PrepStep | null;
  charged: number;
  reserved: number;
  notify: boolean;
  currentVersion: number | null;
  pendingVersion: number | null;
  turnsTotal: number;
  createdAt: number;
  changedAt: number;
};
type AccountRecord = { balance: number; slotLimit: number };
type TurnRecord = Turn;
type TakeRecord = Take & { audio: Blob };
type VideoRecord = { projectId: ProjectId; blob: Blob; stamp?: string };
type ResultRecord = ResultVersion & { attempts: number; startedAt: number; blob: Blob | null; mime: string | null; failing: boolean };

const DEFAULT_ACCOUNT: AccountRecord = { balance: 120, slotLimit: FREE_SLOT_LIMIT };
const DEFAULT_SETTINGS: DemoSettings = { outcome: "ready", assemblyFails: false, turns: 0, turnMs: 0, speed: 1, payment: "success", paymentDelayMs: 1200 };

const now = () => Date.now();
const newId = () => projectId(globalThis.crypto.randomUUID().slice(0, 8));

/* ---------- small helpers ---------- */

async function account(): Promise<AccountRecord> {
  return (await db.get<AccountRecord>("kv", "account")) ?? DEFAULT_ACCOUNT;
}
async function settings(): Promise<DemoSettings> {
  return { ...DEFAULT_SETTINGS, ...((await db.get<Partial<DemoSettings>>("kv", "settings")) ?? {}) };
}

const reservedTotal = (projects: ProjectRecord[]) => projects.reduce((sum, p) => sum + p.reserved, 0);

function startRun(store: IDBObjectStore, p: ProjectRecord): string {
  const at = now();
  const money = runAfter("start", priceOf(p.section));
  const id = crypto.randomUUID();
  store.put({ id, kind: "run", at, updatedAt: at, projectId: p.id, projectName: p.name,
    ...money, amount: runAmount(money) } satisfies HistoryRow);
  return id;
}

async function finishRun(store: IDBObjectStore, p: ProjectRecord, event: Parameters<typeof runAfter>[0], charge = 0): Promise<void> {
  const row = p.runId ? await db.req(store.get(p.runId)) as HistoryRow | undefined : undefined;
  // Never commit money without its row, including when storage has been damaged.
  if (!row || row.kind !== "run") throw new Error("Missing run history");
  const money = runAfter(event, priceOf(p.section), charge);
  store.put({ ...row, ...money, amount: runAmount(money), updatedAt: now() } satisfies HistoryRow);
}

function stateOf(p: ProjectRecord, t: number): { state: ProjectState; step: PrepStep | null; stepProgress: number; secondsLeft: number | null; turnsFound: number } {
  if (p.state === "preparing" && p.run) {
    const s = prepStatus(p.run, t);
    if (s.phase === "queued") return { state: "queued", step: null, stepProgress: 0, secondsLeft: Math.ceil(s.msLeft / 1000), turnsFound: 0 };
    if (s.phase === "preparing") return { state: "preparing", step: s.step, stepProgress: s.stepProgress, secondsLeft: Math.ceil(s.msLeft / 1000), turnsFound: turnsFoundAt(s, p.turnsTotal) };
  }
  return { state: p.state, step: null, stepProgress: 0, secondsLeft: null, turnsFound: p.state === "recording" || p.state === "done" || p.state === "assembling" ? p.turnsTotal : 0 };
}

async function takesOf(id: ProjectId): Promise<TakeRecord[]> {
  return db.getAll<TakeRecord>("takes", db.byProject(id));
}

function nextTurnOf(takes: { n: number }[], turnsTotal: number): number {
  const have = new Set(takes.map((k) => k.n));
  for (let n = 1; n <= turnsTotal; n++) if (!have.has(n)) return n;
  return Math.max(1, turnsTotal);
}

function toProject(p: ProjectRecord, takes: TakeRecord[], t = now()): Project {
  const d = stateOf(p, t);
  return {
    id: p.id,
    name: p.name,
    video: p.video,
    section: p.section,
    price: priceOf(p.section),
    state: d.state,
    step: d.step,
    stepProgress: d.stepProgress,
    turnsFound: d.turnsFound,
    secondsLeft: d.secondsLeft,
    failedAtStep: p.failedAtStep,
    charged: p.charged,
    reserved: p.reserved,
    notify: p.notify,
    currentVersion: p.currentVersion,
    pendingVersion: p.pendingVersion,
    takesDone: takes.length,
    turnsTotal: p.turnsTotal,
    nextTurn: nextTurnOf(takes, p.turnsTotal),
    createdAt: p.createdAt,
    changedAt: p.changedAt,
  };
}

/* ---------- preparation: materialise derived outcomes with their money effects ---------- */

const decoding = new Set<string>();

function writePreparation<T>(
  stores: db.StoreName[], work: (stores: Record<db.StoreName, IDBObjectStore>) => Promise<T>,
  onCommit: (result: T) => void,
): Promise<T> {
  const accountId = db.currentAccountId();
  if (!accountId) return Promise.reject(new db.DataAccessError("guest"));
  return withAccountDataLock(accountId, async () => {
    const result = await db.write(stores, work, undefined, { accountId });
    onCommit(result);
    return result;
  });
}

async function advance(id: ProjectId): Promise<ProjectRecord | undefined> {
  const before = await db.get<ProjectRecord>("projects", id);
  if (!before || before.state !== "preparing" || !before.run) return before;
  const status = prepStatus(before.run, now());
  if (status.phase !== "failed" && status.phase !== "ready" && status.phase !== "no_dialogue") return before;

  const { project: after } = await writePreparation(["projects", "kv", "turns", "history"], async (s) => {
    const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
    if (!p || p.state !== "preparing" || !p.run) return { project: p, settled: false }; // another tab got here first
    const status = prepStatus(p.run, now());
    if (status.phase !== "failed" && status.phase !== "ready" && status.phase !== "no_dialogue") return { project: p, settled: false };
    const all = (await db.req(s.projects.getAll())) as ProjectRecord[];
    const acc = ((await db.req(s.kv.get("account"))) as AccountRecord | undefined) ?? DEFAULT_ACCOUNT;
    const ledger = { balance: acc.balance, reserved: reservedTotal(all) };
    const money = { reserved: p.reserved, charged: p.charged };
    let next: ProjectRecord;
    if (status.phase === "failed") {
      const [a, m] = refund(ledger, money);
      s.kv.put({ ...acc, balance: a.balance }, "account");
      next = { ...p, ...m, state: "failed", failedAtStep: status.step, run: null, changedAt: status.at };
    } else {
      const [a, m] = settle(ledger, money);
      s.kv.put({ ...acc, balance: a.balance }, "account");
      next = { ...p, ...m, state: status.phase === "ready" ? "recording" : "no_dialogue", run: null, failedAtStep: null, changedAt: status.at };
      if (status.phase === "ready") {
        const cfg = ((await db.req(s.kv.get("settings"))) as Partial<DemoSettings> | undefined) ?? {};
        for (const plan of planTurns(p.section, p.turnsTotal, cfg.turnMs)) {
          s.turns.put({ projectId: id, n: plan.n, startMs: plan.startMs, windowMs: plan.windowMs, text: plan.text, originalPeaks: [] } satisfies TurnRecord);
        }
      }
    }
    await finishRun(s.history, p, status.phase === "failed" ? "failure" : "settle");
    s.projects.put(next);
    return { project: next, settled: true };
  }, ({ settled }) => {
    if (!settled) return;
    db.emit({ kind: "credits" });
    db.emit({ projectId: id, kind: "project" });
  });
  if (after?.state === "recording") void decodeTurnPeaks(id);
  return after;
}

/** Original peaks for each turn window, decoded from the user's own video (outside the transaction). */
async function decodeTurnPeaks(id: ProjectId): Promise<void> {
  if (decoding.has(id) || typeof window === "undefined" || !window.AudioContext) return;
  decoding.add(id);
  try {
    const video = await db.get<VideoRecord>("videos", id);
    const turns = await db.getAll<TurnRecord>("turns", db.byProject(id));
    if (!video || turns.every((t) => t.originalPeaks.length > 0)) return;
    const buffer = await decodeAudio(video.blob);
    await db.write(["turns"], async (s) => {
      const current = (await db.req(s.turns.getAll(db.byProject(id)))) as TurnRecord[];
      for (const t of current) s.turns.put({ ...t, originalPeaks: buffer ? waveformRange(buffer, t.startMs, t.startMs + t.windowMs) : t.originalPeaks.length ? t.originalPeaks : Array(64).fill(0.05) });
    });
    db.emit({ projectId: id, kind: "turns" });
  } finally {
    decoding.delete(id);
  }
}

/* ---------- result rendering ---------- */

const rendering = new Map<string, Promise<void>>();
const progressMem = new Map<string, number>();
const renderKey = (id: string, n: number) => `${id}:${n}`;

async function ensureRendering(id: ProjectId): Promise<void> {
  const versions = await db.getAll<ResultRecord>("results", db.byProject(id));
  for (const v of versions) {
    if (v.state !== "assembling") continue;
    const key = renderKey(id, v.number);
    if (rendering.has(key)) continue;
    const task = runRender(id, v.number).catch((error: unknown) => {
      if (!(error instanceof db.DataAccessError)) console.warn("[mock] render failed", error);
    }).finally(() => rendering.delete(key));
    rendering.set(key, task);
  }
}

async function runRender(id: ProjectId, number: number): Promise<void> {
  const run = async () => {
    const v = await db.get<ResultRecord>("results", [id, number]);
    const p = await db.get<ProjectRecord>("projects", id);
    if (!v || !p || v.state !== "assembling") return;
    const cfg = await settings();
    let blob: Blob | null = null;
    let mime: string | null = null;
    let format: FileFormat | null = null;
    let failed = false;
    for (let attempt = 1; attempt <= 2 && !blob; attempt += 1) {
      // one automatic retry before "failed" (FR-019)
      try {
        if (v.failing || cfg.assemblyFails) {
          await new Promise((r) => setTimeout(r, 1500 / cfg.speed));
          throw new Error("demo failure");
        }
        const video = await db.get<VideoRecord>("videos", id);
        const turns = await db.getAll<TurnRecord>("turns", db.byProject(id));
        const takes = await takesOf(id);
        if (!video) throw new Error("no video");
        const out = await renderMix({
          video: video.blob,
          section: p.section,
          turns: turns.map((t) => ({ startMs: t.startMs, windowMs: t.windowMs, take: takes.find((k) => k.n === t.n)?.audio ?? null })),
          onProgress: (x) => {
            progressMem.set(renderKey(id, number), x);
            db.emit({ projectId: id, kind: "result-progress" });
          },
        });
        blob = out.blob;
        mime = out.mime;
        format = out.format;
      } catch (err) {
        console.warn("[mock] render attempt failed", attempt, err);
        failed = attempt === 2;
      }
    }
    progressMem.delete(renderKey(id, number));
    await db.write(["results", "projects"], async (s) => {
      const cur = (await db.req(s.results.get([id, number]))) as ResultRecord | undefined;
      const proj = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
      if (!cur || !proj || cur.state !== "assembling" || cur.startedAt !== v.startedAt) return;
      if (blob && !failed) {
        s.results.put({ ...cur, state: "ready", progress: 1, blob, mime, format, fileName: `${proj.name}.${format}` });
        if (proj.state === "assembling") s.projects.put({ ...proj, state: "done", currentVersion: number, pendingVersion: null, changedAt: now() });
        else s.projects.put({ ...proj, changedAt: now() });
      } else {
        s.results.put({ ...cur, state: "failed", progress: 0 });
        if (proj.state === "assembling") s.projects.put({ ...proj, state: "assembly_failed", changedAt: now() });
        else s.projects.put({ ...proj, changedAt: now() });
      }
    });
    db.emit({ projectId: id, kind: "result" });
  };
  // One renderer per version across tabs; a tab that can't take the lock leaves it to the one that has it.
  if (navigator.locks?.request) {
    await navigator.locks.request(`dubbed:render:${id}:${number}`, { ifAvailable: true }, async (lock) => {
      if (lock) await run();
    });
  } else {
    await run();
  }
}

function toVersion(r: ResultRecord): ResultVersion {
  const { attempts: _a, startedAt: _s, blob: _b, mime: _m, failing: _f, ...v } = r;
  return { ...v, progress: r.state === "assembling" ? (progressMem.get(renderKey(r.projectId, r.number)) ?? r.progress) : r.progress };
}

function startVersion(p: ProjectRecord, takes: TakeRecord[], number: number, rerecorded: number[]): ResultRecord {
  const record: ResultRecord = {
    projectId: p.id,
    number,
    state: "assembling",
    progress: 0,
    takes: Object.fromEntries(takes.map((t) => [t.n, t.savedAt])),
    format: recordableFormat()?.format ?? null,
    fileName: null,
    rerecorded,
    attempts: 0,
    startedAt: now(),
    blob: null,
    mime: null,
    failing: false,
  };
  return record;
}

/* ---------- object URLs (one per blob, revoked on change) ---------- */

// IndexedDB hands out a fresh Blob object on every read, so identity is a stamp (when it was saved), never the object:
// a re-read must not revoke the URL a <video> / <audio> is playing from.
const urls = new Map<string, { stamp: number | string | undefined; url: string }>();
function urlFor(key: string, blob: Blob, stamp: number | string | undefined): string {
  const cur = urls.get(key);
  if (cur && cur.stamp === stamp) return cur.url;
  if (cur) URL.revokeObjectURL(cur.url);
  const url = URL.createObjectURL(blob);
  urls.set(key, { stamp, url });
  return url;
}

/** A removed project: free every object URL made for it (keys are `<kind>:<projectId>[:…]`). */
function revokeUrls(projectId: string) {
  for (const [key, cur] of urls) {
    if (key.split(":")[1] !== projectId) continue;
    URL.revokeObjectURL(cur.url);
    urls.delete(key);
  }
}

/* ---------- the adapter ---------- */

export function createMockServices(): Services {
  const authFlags = { failAuth: false, googleFail: false };
  let failCards = false;
  let failCardWrite = false;
  const services: Services = {
    adapter: "mock",
    auth: createMockAuth(authFlags),
    subscribe: db.subscribe,

    credits,
    cards: createMockCards({
      consumeFailure: (kind) => {
        const failed = failCards || (kind !== "read" && failCardWrite);
        if (kind === "read") failCards = false; else { failCards = false; failCardWrite = false; }
        return failed;
      },
      write: (stores, work, scope) => db.write(stores, work, undefined, scope),
    }),

    account: {
      async get(): Promise<Account> {
        const all = await db.getAll<ProjectRecord>("projects");
        await Promise.all(all.filter((p) => p.state === "preparing").map((p) => advance(p.id)));
        return db.read(["kv", "projects"], async (s) => {
          const fresh = (await db.req(s.projects.getAll())) as ProjectRecord[];
          const acc = ((await db.req(s.kv.get("account"))) as AccountRecord | undefined) ?? DEFAULT_ACCOUNT;
          return { balance: acc.balance, reserved: reservedTotal(fresh), slotLimit: acc.slotLimit, slotsUsed: fresh.length };
        });
      },
    },

    upload: {
      precheck(file) {
        if (!isAcceptedFile(file)) return fail("type");
        if (file.size > MAX_FILE_BYTES) return fail("size");
        return ok(undefined);
      },
      async upload(file, opts) {
        const all = await db.getAll<ProjectRecord>("projects");
        const acc = await account();
        const replacing = opts.replace ? all.find((p) => p.id === opts.replace && canReplaceVideo(p.state)) : undefined;
        if (!replacing && all.length >= acc.slotLimit) return fail("no-slot");
        // "Upload": local, so simulate network progress (≈ 1.5 s + size), abortable.
        const total = 1200 + Math.min(3000, file.size / 20_000);
        const t0 = now();
        while (now() - t0 < total) {
          if (opts.signal.aborted) return fail("aborted");
          opts.onProgress(Math.min(1, (now() - t0) / total));
          await new Promise((r) => setTimeout(r, 100));
        }
        opts.onProgress(1);
        opts.onChecking?.();
        let probe;
        try {
          probe = await probeVideo(file);
        } catch {
          return fail("broken");
        }
        if (opts.signal.aborted) return fail("aborted");
        if (probe.durationMs > MAX_VIDEO_MS) return fail("length");
        if (probe.durationMs < MIN_SECTION_MS) return fail("short");
        const audio = await decodeAudio(file);
        if (!audio) return fail("no-audio");
        if (opts.signal.aborted) return fail("aborted");

        const t = now();
        const id = replacing?.id ?? newId();
        const sourceId = globalThis.crypto.randomUUID();
        const record: ProjectRecord = {
          id,
          name: nameFromFile(file.name),
          video: { durationMs: probe.durationMs, width: probe.width, height: probe.height, fileName: file.name, mime: file.type, sourceId },
          section: defaultSection(probe.durationMs),
          state: "draft",
          run: null,
          runId: null,
          failedAtStep: null,
          charged: 0,
          reserved: 0,
          notify: false,
          currentVersion: null,
          pendingVersion: null,
          turnsTotal: 0,
          createdAt: replacing?.createdAt ?? t,
          changedAt: t,
        };
        const outcome = await db.write(["projects", "videos", "kv"], async (s) => {
          const current = replacing ? (await db.req(s.projects.get(id))) as ProjectRecord | undefined : undefined;
          if (opts.replace && (!current || !canReplaceVideo(current.state))) return fail("no-slot" as const);
          const count = ((await db.req(s.projects.getAll())) as ProjectRecord[]).length;
          const latestAccount = ((await db.req(s.kv.get("account"))) as AccountRecord | undefined) ?? DEFAULT_ACCOUNT;
          if (opts.signal.aborted) return fail("aborted" as const);
          if (!replacing && count >= latestAccount.slotLimit) return fail("no-slot" as const);
          s.projects.put(record);
          s.videos.put({ projectId: id, blob: file, stamp: sourceId } satisfies VideoRecord);
          return ok(undefined);
        }, opts.signal).catch(() => opts.signal.aborted ? fail("aborted" as const) : fail("storage" as const));
        if (!outcome.ok) return outcome;
        db.emit({ projectId: id, kind: "project" });
        return ok(toProject(record, []));
      },
    },

    projects: {
      async list(): Promise<ProjectSummary[]> {
        if ((await settings()).failProjects) throw new Error("projects read failed (demo)");
        const ids = (await db.getAll<ProjectRecord>("projects")).map((p) => p.id);
        const fresh = (await Promise.all(ids.map(advance))).filter((p): p is ProjectRecord => Boolean(p));
        const results = await db.getAll<ResultRecord>("results");
        const out = await Promise.all(
          fresh.map(async (p) => {
            if (p.state === "assembling" || p.pendingVersion !== null) void ensureRendering(p.id);
            const proj = toProject(p, await takesOf(p.id));
            const pending = results.find((r) => r.projectId === p.id && r.number === p.pendingVersion);
            return {
              id: proj.id,
              name: proj.name,
              state: proj.state,
              step: proj.step,
              takesDone: proj.takesDone,
              turnsTotal: proj.turnsTotal,
              nextTurn: proj.nextTurn,
              currentVersion: proj.currentVersion,
              pendingVersion: proj.pendingVersion,
              changedAt: proj.changedAt,
              video: proj.video,
              section: proj.section,
              pendingAssembling: pending?.state === "assembling",
            } satisfies ProjectSummary;
          }),
        );
        return out.sort((a, b) => b.changedAt - a.changedAt);
      },

      async get(id) {
        const p = await advance(id);
        if (!p) return null;
        if (p.state === "recording") void decodeTurnPeaks(id);
        if (p.state === "assembling" || p.pendingVersion !== null) void ensureRendering(id);
        return toProject(p, await takesOf(id));
      },

      async currentDraft(id) {
        const drafts = (await db.getAll<ProjectRecord>("projects")).filter((p) => p.state === "draft" && (!id || p.id === id));
        drafts.sort((a, b) => b.changedAt - a.changedAt);
        return drafts[0] ? toProject(drafts[0], []) : null;
      },

      async setSection(id, section) {
        const result = await db.write(["projects"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (!p || p.state !== "draft") return fail("state" as const);
          if (!isValidSection(section, p.video.durationMs)) return fail("range" as const);
          const next = { ...p, section, changedAt: now() };
          s.projects.put(next);
          return ok(toProject(next, []));
        });
        if (result.ok) db.emit({ projectId: id, kind: "project" });
        return result;
      },

      async start(id) {
        const cfg = await settings();
        const result = await writePreparation(["projects", "kv", "history"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (!p || p.state !== "draft") return fail("state" as const);
          const all = (await db.req(s.projects.getAll())) as ProjectRecord[];
          const acc = ((await db.req(s.kv.get("account"))) as AccountRecord | undefined) ?? DEFAULT_ACCOUNT;
          const price = priceOf(p.section);
          if (acc.balance < price) return fail("credits" as const);
          const [a, m] = reserve({ balance: acc.balance, reserved: reservedTotal(all) }, { reserved: p.reserved, charged: p.charged }, price);
          const total = cfg.outcome === "no-dialogue" ? 0 : turnCount(p.section, cfg.turns);
          const next: ProjectRecord = {
            ...p,
            ...m,
            state: "preparing",
            runId: startRun(s.history, p),
            run: { startedAt: now(), fromStep: 1, queued: true, outcome: cfg.outcome === "ready" && total === 0 ? "no-dialogue" : cfg.outcome, speed: cfg.speed },
            turnsTotal: total,
            changedAt: now(),
          };
          s.kv.put({ ...acc, balance: a.balance }, "account");
          s.projects.put(next);
          return ok(next);
        }, (result) => {
          if (!result.ok) return;
          db.emit({ projectId: id, kind: "project" });
          db.emit({ kind: "credits" });
        }).catch(() => fail("storage" as const));
        if (!result.ok) return result;
        return ok(toProject(result.value, []));
      },

      async cancelQuote(id) {
        const p = await advance(id);
        if (!p || p.state !== "preparing" || !p.run) return { stepsDone: 0, charge: 0, refund: 0 };
        const s = prepStatus(p.run, now());
        const stepsDone = s.phase === "preparing" ? s.stepsDone : 0;
        const charge = cancelCharge(priceOf(p.section), stepsDone);
        return { stepsDone, charge, refund: Math.max(0, p.reserved - charge) };
      },

      async cancel(id) {
        await advance(id);
        return writePreparation(["projects", "kv", "videos", "history"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (!p) return fail("not-found" as const);
          if (p.state !== "preparing" || !p.run) return fail("state" as const);
          const status = prepStatus(p.run, now());
          if (status.phase !== "queued" && status.phase !== "preparing") return fail("state" as const);
          const charge = cancelCharge(priceOf(p.section), status.phase === "preparing" ? status.stepsDone : 0);
          const all = (await db.req(s.projects.getAll())) as ProjectRecord[];
          const acc = ((await db.req(s.kv.get("account"))) as AccountRecord | undefined) ?? DEFAULT_ACCOUNT;
          const [a, m] = cancelMoney({ balance: acc.balance, reserved: reservedTotal(all) }, { reserved: p.reserved, charged: p.charged }, charge);
          s.kv.put({ ...acc, balance: a.balance }, "account");
          await finishRun(s.history, p, charge === 0 ? "cancel-waiting" : "cancel-after-steps", charge);
          s.projects.delete(id); // cancelled = removed, slot freed
          s.videos.delete(id);
          return ok({ charged: m.charged });
        }, (result) => {
          if (!result.ok) return;
          db.emit({ projectId: id, kind: "removed" });
          db.emit({ kind: "credits" });
        });
      },

      async retry(id) {
        const cfg = await settings();
        const result = await writePreparation(["projects", "kv", "history"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (!p || p.state !== "failed") return fail("state" as const);
          const all = (await db.req(s.projects.getAll())) as ProjectRecord[];
          const acc = ((await db.req(s.kv.get("account"))) as AccountRecord | undefined) ?? DEFAULT_ACCOUNT;
          const price = priceOf(p.section);
          if (acc.balance < price) return fail("credits" as const);
          const [a, m] = reserve({ balance: acc.balance, reserved: reservedTotal(all) }, { reserved: p.reserved, charged: p.charged }, price);
          // the demo failure happens once: Try again succeeds (unless a new outcome was chosen)
          const outcome = cfg.outcome.startsWith("failed@") || cfg.outcome === "ready" ? (p.turnsTotal === 0 ? "no-dialogue" : "ready") : cfg.outcome;
          const next: ProjectRecord = {
            ...p,
            ...m,
            state: "preparing",
            runId: startRun(s.history, p),
            run: { startedAt: now(), fromStep: p.failedAtStep ?? 1, queued: false, outcome, speed: cfg.speed },
            changedAt: now(),
          };
          s.kv.put({ ...acc, balance: a.balance }, "account");
          s.projects.put(next);
          return ok(next);
        }, (result) => {
          if (!result.ok) return;
          db.emit({ projectId: id, kind: "project" });
          db.emit({ kind: "credits" });
        });
        if (!result.ok) return result;
        return ok(toProject(result.value, []));
      },

      async setNotify(id, on) {
        await db.write(["projects"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (p) s.projects.put({ ...p, notify: on });
        });
        db.emit({ projectId: id, kind: "project" });
      },

      async rename(id, name) {
        const clean = name.trim();
        if (!clean) return;
        await db.write(["projects"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (p) s.projects.put({ ...p, name: clean, changedAt: now() });
        });
        db.emit({ projectId: id, kind: "project" });
      },

      async remove(id) {
        const removed = await db.write(["projects", "videos", "turns", "takes", "results"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (p?.state === "preparing") return false;
          s.projects.delete(id);
          s.videos.delete(id);
          s.turns.delete(db.byProject(id));
          s.takes.delete(db.byProject(id));
          s.results.delete(db.byProject(id));
          return true;
        });
        if (!removed) return fail("state");
        revokeUrls(id);
        db.emit({ projectId: id, kind: "removed" });
        return ok(undefined);
      },

      async videoUrl(id) {
        const v = await db.get<VideoRecord>("videos", id);
        return v ? urlFor(`video:${id}`, v.blob, v.stamp) : null;
      },
    },

    studio: {
      async turns(id) {
        const turns = await db.getAll<TurnRecord>("turns", db.byProject(id));
        if (turns.some((t) => t.originalPeaks.length === 0)) void decodeTurnPeaks(id);
        return turns.sort((a, b) => a.n - b.n);
      },
      async takes(id) {
        return (await takesOf(id)).map(({ audio: _a, ...t }) => t);
      },
      async take(id, n) {
        const t = await db.get<TakeRecord>("takes", [id, n]);
        if (!t) return null;
        const { audio: _a, ...take } = t;
        return take;
      },
      async takeUrl(id, n) {
        const t = await db.get<TakeRecord>("takes", [id, n]);
        return t ? urlFor(`take:${id}:${n}`, t.audio, t.savedAt) : null;
      },
      async acquireCapture(id) {
        const lock = await tryAcquire(id);
        if (!lock) return fail("busy-elsewhere");
        return ok({ projectId: id, release: () => lock.release() });
      },
      whenCaptureFree: (id, signal) => whenFree(id, signal),

      async record(lease, n, opts) {
        const id = lease.projectId;
        try {
          // re-record is blocked while any version assembles: the takes being mixed must not change under the renderer
          const assembling = (await db.getAll<ResultRecord>("results", db.byProject(id))).some((v) => v.state === "assembling");
          if (assembling || (await db.get<ProjectRecord>("projects", id))?.state === "assembling") return fail("assembling");
          const session = await services.auth.session();
          const capture = await captureFixedWindow({
            durationMs: opts.windowMs,
            deviceId: session ? loadMicrophone(session.accountId)?.deviceId : undefined,
            signal: opts.signal,
            stop: opts.stop,
            onStarted: opts.onStarted,
            onProgress: opts.onProgress,
          });
          if (opts.signal.aborted) return fail("interrupted");
          const saved = await db.write(["takes", "projects", "results"], async (s) => {
            const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
            if (!p) return fail("interrupted" as const);
            const versions = (await db.req(s.results.getAll(db.byProject(id)))) as ResultRecord[];
            if (p.state === "assembling" || versions.some((v) => v.state === "assembling")) return fail("assembling" as const);
            const take: TakeRecord = {
              projectId: id,
              n,
              mime: capture.mimeType,
              peaks: capture.peaks,
              durationMs: capture.elapsedMs,
              savedAt: now(),
              // after the first version exists, a new take is "not built yet" until a new version is built
              inVersion: p.currentVersion !== null ? null : 0,
              audio: capture.blob,
            };
            if (opts.signal.aborted) return fail("interrupted" as const);
            s.takes.put(take);
            s.projects.put({ ...p, changedAt: now() });
            const { audio: _a, ...saved } = take;
            return ok(saved);
          }, opts.signal); // saved = durable only after commit (research R5)
          if (saved.ok) db.emit({ projectId: id, kind: "take" });
          return saved;
        } catch (error) {
          if (error instanceof MicrophoneError) return fail(error.kind);
          return fail("interrupted");
        }
      },

      async buildResult(id) {
        const result = await db.write(["results", "projects", "takes", "turns"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (!p || (p.state !== "recording" && p.state !== "assembly_failed")) return fail("state" as const);
          const takes = (await db.req(s.takes.getAll(db.byProject(id)))) as TakeRecord[];
          const turns = (await db.req(s.turns.getAll(db.byProject(id)))) as TurnRecord[];
          if (turns.some((t) => !takes.find((k) => k.n === t.n))) return fail("missing-takes" as const);
          const previous = (await db.req(s.results.get([id, 1]))) as ResultRecord | undefined;
          const version = startVersion(p, takes, 1, []);
          version.startedAt = Math.max(version.startedAt, (previous?.startedAt ?? -1) + 1);
          s.results.put(version);
          s.projects.put({ ...p, state: "assembling", changedAt: now() });
          for (const t of takes) s.takes.put({ ...t, inVersion: 1 });
          return ok(toVersion(version));
        }).catch(() => fail("storage" as const));
        if (result.ok) {
          db.emit({ projectId: id, kind: "result" });
          void ensureRendering(id);
        }
        return result;
      },

      async buildNewVersion(id) {
        const result = await db.write(["results", "projects", "takes"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (!p || p.state !== "done" || p.currentVersion === null) return fail("state" as const);
          const versions = (await db.req(s.results.getAll(db.byProject(id)))) as ResultRecord[];
          if (versions.some((v) => v.state === "assembling")) return fail("assembling" as const);
          const takes = (await db.req(s.takes.getAll(db.byProject(id)))) as TakeRecord[];
          const fresh = takes.filter((t) => t.inVersion === null);
          if (fresh.length === 0) return fail("nothing-new" as const);
          // a pending version that was never switched to is replaced: the new one also carries its re-recorded turns
          const carried = takes.filter((t) => t.inVersion !== null && t.inVersion === p.pendingVersion);
          const number = Math.max(...versions.map((v) => v.number)) + 1;
          const version = startVersion(p, takes, number, [...fresh, ...carried].map((t) => t.n).sort((a, b) => a - b));
          if (p.pendingVersion !== null) s.results.delete([id, p.pendingVersion]);
          s.results.put(version);
          s.projects.put({ ...p, pendingVersion: number, changedAt: now() });
          for (const t of [...fresh, ...carried]) s.takes.put({ ...t, inVersion: number });
          return ok(toVersion(version));
        }).catch(() => fail("storage" as const));
        if (result.ok) {
          db.emit({ projectId: id, kind: "result" });
          void ensureRendering(id);
        }
        return result;
      },
    },

    result: {
      async get(id) {
        const p = await db.get<ProjectRecord>("projects", id);
        if (!p) return { current: null, pending: null };
        void ensureRendering(id);
        const versions = await db.getAll<ResultRecord>("results", db.byProject(id));
        // first version while assembling / failed counts as "pending" with no current
        const currentNo = p.currentVersion;
        const pendingNo = p.pendingVersion ?? (currentNo === null ? Math.max(0, ...versions.map((v) => v.number)) || null : null);
        const current = versions.find((v) => v.number === currentNo);
        const pending = versions.find((v) => v.number === pendingNo);
        return { current: current ? toVersion(current) : null, pending: pending ? toVersion(pending) : null };
      },
      async player(id, number) {
        const v = await db.get<ResultRecord>("results", [id, number]);
        const p = await db.get<ProjectRecord>("projects", id);
        if (!v?.blob || !v.format || !p) return null;
        return { url: urlFor(`result:${id}:${number}`, v.blob, v.startedAt), durationMs: p.section.endMs - p.section.startMs, format: v.format };
      },
      async file(id, number) {
        const v = await db.get<ResultRecord>("results", [id, number]);
        if (!v?.blob || !v.fileName) return null;
        return { blob: v.blob, fileName: v.fileName, mime: v.mime ?? v.blob.type };
      },
      async switchTo(id, number) {
        await db.write(["results", "projects"], async (s) => {
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          const v = (await db.req(s.results.get([id, number]))) as ResultRecord | undefined;
          if (!p || p.pendingVersion !== number || v?.state !== "ready") return;
          if (p.currentVersion !== null) s.results.delete([id, p.currentVersion]); // the old version is gone
          s.projects.put({ ...p, currentVersion: number, pendingVersion: null, changedAt: now() });
        });
        db.emit({ projectId: id, kind: "result" });
      },
      async retry(id, number) {
        const retried = await db.write(["results", "projects", "takes", "kv"], async (s) => {
          const v = (await db.req(s.results.get([id, number]))) as ResultRecord | undefined;
          const p = (await db.req(s.projects.get(id))) as ProjectRecord | undefined;
          if (!v || !p || v.state !== "failed") {
            console.warn("[mock] retry ignored: version missing or not failed", { id, number, version: v?.state ?? null, project: p?.state ?? null });
            return false;
          }
          // Owner decision (2026-11-13): Try again builds from the takes as they are now, not historical audio.
          const takes = (await db.req(s.takes.getAll(db.byProject(id)))) as TakeRecord[];
          const fresh = takes.filter((t) => t.inVersion === null);
          const rerecorded = [...new Set([...v.rerecorded, ...fresh.map((t) => t.n)])].sort((a, b) => a - b);
          s.results.put({ ...v, takes: Object.fromEntries(takes.map((t) => [t.n, t.savedAt])), rerecorded, state: "assembling", progress: 0, startedAt: Math.max(now(), v.startedAt + 1), failing: false });
          for (const t of p.currentVersion === null ? takes : fresh) s.takes.put({ ...t, inVersion: number });
          if (p.state === "assembly_failed") s.projects.put({ ...p, state: "assembling", changedAt: now() });
          // Clear the demo failure in the same transaction, before any poll can start the renderer.
          const cur = ((await db.req(s.kv.get("settings"))) as Partial<DemoSettings> | undefined) ?? {};
          s.kv.put({ ...cur, assemblyFails: false }, "settings");
          return true;
        });
        if (!retried) {
          console.warn("[mock] retry did nothing", id, number);
          return;
        }
        db.emit({ projectId: id, kind: "result" });
        void ensureRendering(id);
      },
    },

    demo: {
      async lastCode(email, purpose) {
        return authDb.read(["accounts", "codes"], async (s) => {
          const account = await authDb.req(s.accounts.index("email").get(normaliseEmail(email))) as authDb.AuthAccount | undefined;
          if (!account) return null;
          const code = await authDb.req(s.codes.get([account.id, purpose])) as authDb.EmailCode | undefined;
          return code && code.expiresAt > now() && code.wrongAttempts < 5 ? code.code : null;
        });
      },
      async reset() {
        const passwordHash = await authDb.hashPassword("dubbed-demo");
        const accounts = await authDb.read(["accounts"], (s) => authDb.req(s.accounts.getAll())) as authDb.AuthAccount[];
        const current = await authDb.currentAccount();
        if (current?.id === "demo" && current.stage === "active") {
          await db.write([...db.STORES], (s) => {
            for (const name of db.STORES) s[name].clear();
            s.kv.put(DEFAULT_ACCOUNT, "account");
            s.kv.put(DEFAULT_SETTINGS, "settings");
            s.history.put(db.welcomeRow(now()));
          });
        } else {
          await db.deleteDataDb("dubbed-mock");
        }
        await services.auth.signOut();
        for (const name of await db.registeredAndOrphanedDataDbs(accounts.map((account) => account.dataDb))) {
          await db.deleteDataDb(name);
        }
        await authDb.write([...authDb.STORES], (s) => {
          for (const name of authDb.STORES) s[name].clear();
          const at = now();
          s.accounts.put({ id: "demo", email: "demo@dubbed.test", passwordHash, google: null, stage: "active",
            createdAt: at, activatedAt: at, dataDb: "dubbed-mock" } satisfies authDb.AuthAccount);
        });
        authFlags.failAuth = false;
        authFlags.googleFail = false;
        failCards = false;
        failCardWrite = false;
        db.emit({ kind: "reset" });
      },
      async set(p) {
        if (p.signin) {
          await authDb.signInDemo();
          db.emit({ kind: "session" });
        }
        if (p.signout) await services.auth.signOut();
        if (p.codeExpire) await authDb.write(["codes"], async (s) => {
          const codes = await authDb.req(s.codes.getAll()) as (authDb.EmailCode | authDb.ResetTicket)[];
          for (const code of codes) s.codes.put({ ...code, expiresAt: 0 });
        });
        if (p.failAuth) authFlags.failAuth = true;
        if (p.googleFail) authFlags.googleFail = true;
        if (p.failCards) failCards = true;
        if (p.failCardWrite) failCardWrite = true;
        const { balance, slotLimit, fillSlots, signin: _signin, signout: _signout, codeExpire: _expire,
          failAuth: _failAuth, googleFail: _googleFail, failCards: _failCards, failCardWrite: _failCardWrite, ...rest } = p;
        if (Object.keys(rest).length === 0 && balance === undefined && slotLimit === undefined && !fillSlots) return;
        const signedIn = await authDb.currentAccount();
        if (!signedIn || signedIn.stage !== "active") return;
        await db.write(["kv", "projects", "history"], async (s) => {
          const acc = ((await db.req(s.kv.get("account"))) as AccountRecord | undefined) ?? DEFAULT_ACCOUNT;
          if (balance !== undefined && balance !== acc.balance) {
            s.history.put({ id: crypto.randomUUID(), kind: "adjustment", at: now(), amount: balance - acc.balance } satisfies HistoryRow);
          }
          const cur = ((await db.req(s.kv.get("settings"))) as Partial<DemoSettings> | undefined) ?? {};
          const nextLimit = slotLimit !== undefined && isSlotLimit(slotLimit) ? slotLimit : acc.slotLimit;
          s.kv.put({ ...acc, ...(balance !== undefined ? { balance } : {}), slotLimit: nextLimit }, "account");
          s.kv.put({ ...DEFAULT_SETTINGS, ...cur, ...rest }, "settings");
          if (fillSlots) {
            const all = (await db.req(s.projects.getAll())) as ProjectRecord[];
            for (let i = all.length; i < nextLimit; i += 1) s.projects.put(demoDoneProject(i));
          }
        });
        db.emit({ kind: "demo" });
        if (balance !== undefined) db.emit({ kind: "credits" });
      },
    },
  };
  return services;
}

/** A finished placeholder project used by `?demo=slots:full` (it has no video; it only holds a slot). */
function demoDoneProject(i: number): ProjectRecord {
  const t = now() - (i + 1) * 3_600_000;
  return {
    id: projectId(`demo-${i + 1}`),
    name: ["Harbour at dawn", "Rooftop argument", "Night train"][i % 3]!,
    video: { durationMs: 13_000, width: 1280, height: 544, fileName: "demo.mp4", mime: "video/mp4" },
    section: { startMs: 0, endMs: 13_000 },
    state: "no_dialogue",
    run: null,
    runId: null,
    failedAtStep: null,
    charged: 13,
    reserved: 0,
    notify: false,
    currentVersion: null,
    pendingVersion: null,
    turnsTotal: 0,
    createdAt: t,
    changedAt: t,
  };
}

