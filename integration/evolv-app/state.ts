/**
 * Avatar customisation state for the EVOLV app: framework-free, pure TypeScript (no React, no React Native,
 * no platform API). Suggested destination in evolv-app: `apps/mobile/src/avatar/customizer-state.ts`.
 *
 * - the engine is injected (`CustomizerEngine`, a structural subset of `AvatarEnginePort`): every value goes
 *   through its `sanitize`, documents through `toDocument` / `fromDocument`. Nothing here knows an option id;
 * - storage is injected (`KeyValueStorage`, AsyncStorage-shaped `getItem` / `setItem`);
 * - one look per gender: switching base keeps each gender's own choices; the first visit of a gender carries over
 *   the compatible choices (`sanitize({ ...current, gender })`, the engine's rule);
 * - undo of the last changes (bounded stack), a dirty flag against what was last loaded or saved;
 * - a versioned storage envelope with a migration hook for future schema versions; a stored envelope NEWER than
 *   this code is never overwritten silently (`readOnly`).
 *
 * Verified with node --test in the landing repository (integration/evolv-app/state.test.ts) against the real
 * engine, and type-checked inside the app against the real port (see integration README). No device test.
 */

export type Gender = "m" | "f";

/** What the state needs from a configuration: its gender and a list of accessories (AvatarConfigV1 fits). */
export type AvatarLike = { gender: Gender; accessories: string[] };

export type SanitizeResult<C> = { config: C; warnings: string[] };

/** Structural subset of `AvatarEnginePort` (the port satisfies it as is). */
export interface CustomizerEngine<C extends AvatarLike> {
  defaults(gender: Gender): C;
  sanitize(input: unknown): SanitizeResult<C>;
  toDocument(config: C): unknown;
  fromDocument(document: unknown): { ok: true; value: SanitizeResult<C> } | { ok: false; error: { message: string } };
}

/** AsyncStorage-shaped key-value storage (`@react-native-async-storage/async-storage` fits). */
export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export const ENVELOPE_SCHEMA = "evolv.avatar.customizer";
export const ENVELOPE_VERSION = 1;

/** What is stored: the active gender and one engine document per gender visited. */
export type CustomizerEnvelope = {
  schema: typeof ENVELOPE_SCHEMA;
  version: number;
  gender: Gender;
  documents: Partial<Record<Gender, unknown>>;
};

/**
 * Upgrades a stored envelope from `fromVersion` to `fromVersion + 1`. Keyed by the version it reads.
 * Version 0 is built in: a bare `evolv.avatar` document (the landing's export) becomes an envelope.
 */
export type EnvelopeMigration = (stored: unknown) => unknown;

export type LoadStatus = "empty" | "loaded" | "migrated" | "repaired" | "corrupt" | "newer" | "storage-error";

export type LoadReport = { status: LoadStatus; warnings: string[] };

export type CustomizerSnapshot<C extends AvatarLike> = {
  config: C;
  gender: Gender;
  /** the look of every gender visited (the active one included) */
  looks: Partial<Record<Gender, C>>;
  /** differs from what was last loaded or saved */
  dirty: boolean;
  canUndo: boolean;
  /** repairs reported by the engine for the last change or load (for developer logs, not end users) */
  warnings: string[];
  /** the stored envelope is newer than this code: `save()` refuses until `reset()` or an explicit `save({ force: true })` */
  readOnly: boolean;
};

export type CustomizerOptions<C extends AvatarLike> = {
  engine: CustomizerEngine<C>;
  storage: KeyValueStorage;
  /** storage key (default "evolv.avatar.customizer") */
  key?: string;
  /** starting gender before anything is loaded (default "m") */
  gender?: Gender;
  /** upgrades for future envelope versions, keyed by the version they read (1 → 2 is `migrations[1]`) */
  migrations?: Record<number, EnvelopeMigration>;
  /** undo depth (default 50) */
  historyLimit?: number;
};

export type SaveResult = { ok: true } | { ok: false; reason: "read-only" | "storage-error"; message: string };

export interface AvatarCustomizer<C extends AvatarLike> {
  snapshot(): CustomizerSnapshot<C>;
  /** called after every change of the snapshot; returns the unsubscribe function */
  subscribe(listener: (s: CustomizerSnapshot<C>) => void): () => void;
  /** read the stored state (replaces the current one; clears undo) */
  load(): Promise<LoadReport>;
  /** discard unsaved changes: reload what is stored (alias of `load`) */
  restore(): Promise<LoadReport>;
  /** write the current state; the dirty flag clears on success */
  save(options?: { force?: boolean }): Promise<SaveResult>;
  /** change one field (sanitised by the engine; an invalid value is repaired and reported) */
  set<K extends Exclude<keyof C, "gender">>(slot: K, value: C[K]): void;
  /** several fields at once, one undo step */
  apply(patch: Partial<Omit<C, "gender">>): void;
  toggleAccessory(id: string): void;
  /** switch base; each gender keeps its own look */
  switchGender(gender: Gender): void;
  undo(): boolean;
  /** back to the engine defaults for every gender (one undo step); clears `readOnly` */
  reset(): void;
}

type Model<C> = { gender: Gender; looks: Partial<Record<Gender, C>> };

const isGender = (g: unknown): g is Gender => g === "m" || g === "f";
const copy = <C extends AvatarLike>(c: C): C => ({ ...c, accessories: [...c.accessories] });
const copyModel = <C extends AvatarLike>(m: Model<C>): Model<C> => ({
  gender: m.gender,
  looks: Object.fromEntries(Object.entries(m.looks).map(([g, c]) => [g, copy(c as C)])) as Partial<Record<Gender, C>>,
});

export function createAvatarCustomizer<C extends AvatarLike>(options: CustomizerOptions<C>): AvatarCustomizer<C> {
  const { engine, storage } = options;
  const key = options.key ?? ENVELOPE_SCHEMA;
  const limit = Math.max(1, options.historyLimit ?? 50);
  const migrations: Record<number, EnvelopeMigration> = {
    0: (stored) => {
      const doc = stored as { schema?: unknown; avatar?: { gender?: unknown } };
      const g: Gender = isGender(doc.avatar?.gender) ? doc.avatar.gender : "m";
      return { schema: ENVELOPE_SCHEMA, version: 1, gender: g, documents: { [g]: stored } };
    },
    ...options.migrations,
  };

  const start = options.gender ?? "m";
  let model: Model<C> = { gender: start, looks: { [start]: engine.defaults(start) } };
  let saved = "";
  let history: Model<C>[] = [];
  let warnings: string[] = [];
  let readOnly = false;
  const listeners = new Set<(s: CustomizerSnapshot<C>) => void>();

  const current = (): C => model.looks[model.gender] ?? engine.defaults(model.gender);

  const envelopeOf = (m: Model<C>): CustomizerEnvelope => ({
    schema: ENVELOPE_SCHEMA,
    version: ENVELOPE_VERSION,
    gender: m.gender,
    documents: Object.fromEntries((Object.keys(m.looks) as Gender[]).sort().map((g) => [g, engine.toDocument(m.looks[g] as C)])),
  });
  const fingerprint = (m: Model<C>) => JSON.stringify(envelopeOf(m));

  // the same object until the next change: React's useSyncExternalStore requires a stable snapshot
  let cached: CustomizerSnapshot<C> | undefined;
  const snapshot = (): CustomizerSnapshot<C> =>
    (cached ??= Object.freeze({
      config: copy(current()),
      gender: model.gender,
      looks: copyModel(model).looks,
      dirty: fingerprint(model) !== saved,
      canUndo: history.length > 0,
      warnings: [...warnings],
      readOnly,
    }));
  const emit = () => {
    cached = undefined;
    if (!listeners.size) return;
    const s = snapshot();
    for (const l of listeners) l(s);
  };

  /** Apply a change as one undo step (no step when nothing changed). */
  const commit = (next: Model<C>, w: string[]) => {
    warnings = w;
    if (fingerprint(next) === fingerprint(model)) return emit();
    history = [...history, copyModel(model)].slice(-limit);
    model = next;
    emit();
  };

  const withLook = (c: C): Model<C> => ({ gender: model.gender, looks: { ...copyModel(model).looks, [model.gender]: c } });

  async function load(): Promise<LoadReport> {
    let text: string | null;
    try {
      text = await storage.getItem(key);
    } catch (e) {
      return finish({ status: "storage-error", warnings: [`storage: ${String((e as Error)?.message ?? e)}`] }, undefined);
    }
    if (text === null) return finish({ status: "empty", warnings: [] }, { gender: start, looks: { [start]: engine.defaults(start) } }, true);
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return finish({ status: "corrupt", warnings: ["stored avatar state is not JSON: defaults used, nothing overwritten until the next save"] }, { gender: start, looks: { [start]: engine.defaults(start) } }, true);
    }
    // migrations: bare engine document (v0) and future envelope versions
    let migrated = false;
    const out: string[] = [];
    for (let guard = 0; guard < 100; guard++) {
      const d = data as { schema?: unknown; version?: unknown };
      const version = d?.schema === ENVELOPE_SCHEMA && typeof d.version === "number" ? d.version : d?.schema === "evolv.avatar" ? 0 : undefined;
      if (version === undefined) return finish({ status: "corrupt", warnings: ["stored avatar state has an unknown shape: defaults used"] }, { gender: start, looks: { [start]: engine.defaults(start) } }, true);
      if (version === ENVELOPE_VERSION) break;
      if (version > ENVELOPE_VERSION) {
        readOnly = true;
        return finish({ status: "newer", warnings: [`stored avatar state is version ${version}, this app reads ${ENVELOPE_VERSION}: kept untouched (read-only)`] }, { gender: start, looks: { [start]: engine.defaults(start) } }, false);
      }
      const step = migrations[version];
      if (!step) return finish({ status: "corrupt", warnings: [`no migration from version ${version}`] }, { gender: start, looks: { [start]: engine.defaults(start) } }, true);
      try {
        data = step(data);
      } catch (e) {
        return finish({ status: "corrupt", warnings: [`migration from version ${version} failed: ${String((e as Error)?.message ?? e)}`] }, { gender: start, looks: { [start]: engine.defaults(start) } }, true);
      }
      migrated = true;
      out.push(`migrated from version ${version}`);
    }
    const env = data as CustomizerEnvelope;
    const looks: Partial<Record<Gender, C>> = {};
    let repaired = false;
    for (const g of ["m", "f"] as const) {
      const doc = env.documents?.[g];
      if (doc === undefined) continue;
      const r = engine.fromDocument(doc);
      if (!r.ok) {
        repaired = true;
        out.push(`${g}: ${r.error.message} (dropped)`);
        continue;
      }
      if (r.value.config.gender !== g) {
        repaired = true;
        out.push(`${g}: stored look has gender ${r.value.config.gender} (dropped)`);
        continue;
      }
      if (r.value.warnings.length) repaired = true;
      out.push(...r.value.warnings.map((w) => `${g}: ${w}`));
      looks[g] = r.value.config;
    }
    let gender: Gender = isGender(env.gender) ? env.gender : start;
    if (!isGender(env.gender)) {
      repaired = true;
      out.push("active gender missing");
    }
    if (!looks[gender]) {
      const other = (["m", "f"] as const).find((g) => looks[g]);
      if (other && !isGender(env.gender)) gender = other;
      else looks[gender] = engine.defaults(gender);
    }
    const m: Model<C> = { gender, looks };
    // a repaired or migrated state counts as unsaved, so the repair is written back on the next save
    return finish({ status: repaired ? "repaired" : migrated ? "migrated" : "loaded", warnings: out }, m, false, !(repaired || migrated));
  }

  function finish(report: LoadReport, next: Model<C> | undefined, clearReadOnly = false, clean = true): LoadReport {
    if (clearReadOnly) readOnly = false;
    if (next) {
      model = next;
      history = [];
      // "empty" and "corrupt" start clean (nothing to save yet); repaired/migrated states start dirty
      saved = clean || report.status === "empty" ? fingerprint(model) : "";
    }
    warnings = report.warnings;
    emit();
    return report;
  }

  return {
    snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load,
    restore: load,
    async save(o) {
      if (readOnly && !o?.force) return { ok: false, reason: "read-only", message: "stored avatar state is newer than this app" };
      const text = JSON.stringify(envelopeOf(model));
      try {
        await storage.setItem(key, text);
      } catch (e) {
        return { ok: false, reason: "storage-error", message: String((e as Error)?.message ?? e) };
      }
      saved = text;
      readOnly = false;
      emit();
      return { ok: true };
    },
    set(slot, value) {
      const r = engine.sanitize({ ...current(), [slot]: value });
      commit(withLook(r.config), r.warnings);
    },
    apply(patch) {
      const r = engine.sanitize({ ...current(), ...patch, gender: model.gender });
      commit(withLook(r.config), r.warnings);
    },
    toggleAccessory(id) {
      const c = current();
      const accessories = c.accessories.includes(id) ? c.accessories.filter((a) => a !== id) : [...c.accessories, id];
      const r = engine.sanitize({ ...c, accessories });
      commit(withLook(r.config), r.warnings);
    },
    switchGender(gender) {
      if (gender === model.gender) return;
      const looks = copyModel(model).looks;
      let w: string[] = [];
      if (!looks[gender]) {
        const r = engine.sanitize({ ...current(), gender });
        looks[gender] = r.config;
        w = r.warnings;
      }
      commit({ gender, looks }, w);
    },
    undo() {
      const prev = history[history.length - 1];
      if (!prev) return false;
      history = history.slice(0, -1);
      model = prev;
      warnings = [];
      emit();
      return true;
    },
    reset() {
      readOnly = false;
      commit({ gender: model.gender, looks: { [model.gender]: engine.defaults(model.gender) } }, []);
    },
  };
}
