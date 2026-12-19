import {
  DEFAULT_RULE_CONFIG,
  DailyRecord,
  DraftGame,
  GameDetail,
  InitialDataPayload,
  Player,
  RuleConfig,
  SessionDraft,
  SessionSnapshot,
  SettingRow,
  StorageMode,
  WINDS,
  Wind,
} from '../types/mahjong';
import {
  getNowTimestamp,
  normalizeZero,
  parseRuleSnapshot,
  parseSettingsRowsToRuleConfig,
  ruleConfigToSettingsRows,
  sanitizeRuleConfig,
} from '../utils/mahjongCalc';

export const REQUIRED_API_VERSION = '2.0';

const LS_GAS_URL = 'mj_gas_url';
const LS_STORAGE_MODE = 'mj_storage_mode';
const LS_DRAFT_NEW = 'mj_draft_new';
const LS_DRAFT_NEW_PREFIX = 'mj_draft_new:';
const LS_DRAFT_EDIT = 'mj_draft_edit';
const LS_LOCAL_DB = 'mj_local_db';
const MAX_SAVED_DRAFTS = 10;

export function validateGasUrl(rawUrl: string): {
  valid: boolean;
  message?: string;
} {
  const url = rawUrl.trim();
  if (!url) {
    return { valid: false, message: 'GAS WebアプリURLを入力してください。' };
  }
  if (url.includes('docs.google.com/spreadsheets')) {
    return {
      valid: false,
      message:
        'スプレッドシートのURLが入力されています。Apps ScriptでデプロイしたWebアプリURL（/exec）を入力してください。',
    };
  }
  if (/\/dev(\?.*)?$/.test(url)) {
    return {
      valid: false,
      message:
        'テストデプロイURL（/dev）が入力されています。本番デプロイの末尾が /exec のURLを入力してください。',
    };
  }
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec(\?.*)?$/.test(url)) {
    return {
      valid: false,
      message:
        'URL形式が正しくありません。https://script.google.com/macros/s/.../exec の形式で入力してください。',
    };
  }
  return { valid: true };
}

export interface DraftStorageTarget {
  mode: StorageMode;
  gasUrl: string;
}

interface PersistedDraftEnvelope {
  version: 2;
  storage_mode: StorageMode;
  gas_url: string;
  session_id: string;
  revision: number;
  updated_at: number;
  draft: SessionDraft;
}

export interface RestoreDraftResult {
  draft: SessionDraft | null;
  error?: string;
}

export interface SaveDraftResult {
  draft: SessionDraft;
  saved: boolean;
  conflictWarning?: string;
  error?: string;
}

export interface ClearDraftResult {
  cleared: boolean;
  reason:
    | 'cleared'
    | 'not_found'
    | 'mismatch_session'
    | 'mismatch_target'
    | 'mismatch_revision'
    | 'invalid'
    | 'error';
}

function normalizeDraftTarget(target: DraftStorageTarget): {
  storage_mode: StorageMode;
  gas_url: string;
} {
  return {
    storage_mode: target.mode,
    gas_url: target.mode === 'gas' ? target.gasUrl.trim() : '',
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isFiniteInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isWind(value: unknown): value is Wind {
  return typeof value === 'string' && (WINDS as string[]).includes(value);
}

function validateGameDetail(raw: unknown): GameDetail | null {
  if (!isPlainObject(raw)) return null;
  if (
    !isNonEmptyString(raw.session_id) ||
    !isNonEmptyString(raw.date) ||
    !isFiniteInteger(raw.game_number) ||
    raw.game_number < 1 ||
    !isNonEmptyString(raw.player_id) ||
    typeof raw.player_name !== 'string' ||
    !isWind(raw.wind) ||
    !isFiniteInteger(raw.raw_score) ||
    !isFiniteInteger(raw.rank) ||
    raw.rank < 1 ||
    raw.rank > 4 ||
    typeof raw.is_tobi !== 'boolean' ||
    !isFiniteInteger(raw.tobi_count) ||
    raw.tobi_count < 0 ||
    typeof raw.is_yakitori !== 'boolean' ||
    !isFiniteNumber(raw.final_point)
  ) {
    return null;
  }

  return {
    session_id: raw.session_id,
    date: raw.date,
    game_number: raw.game_number,
    player_id: raw.player_id,
    player_name: raw.player_name,
    wind: raw.wind,
    raw_score: raw.raw_score,
    rank: raw.rank,
    is_tobi: raw.is_tobi,
    tobi_count: raw.tobi_count,
    is_yakitori: raw.is_yakitori,
    final_point: raw.final_point,
  };
}

function validateDraftGame(raw: unknown): DraftGame | null {
  if (!isPlainObject(raw)) return null;
  if (
    !isFiniteInteger(raw.game_number) ||
    raw.game_number < 1 ||
    !Array.isArray(raw.details) ||
    raw.details.length !== 4
  ) {
    return null;
  }

  const details: GameDetail[] = [];
  for (const item of raw.details) {
    const validated = validateGameDetail(item);
    if (!validated) return null;
    details.push(validated);
  }

  return {
    game_number: raw.game_number,
    details,
  };
}

function validateRuleSnapshotObject(raw: unknown): RuleConfig | null {
  if (!isPlainObject(raw)) return null;
  if (raw.game_type !== 'hanchan' && raw.game_type !== 'tonpuu') {
    return null;
  }
  const partial: Partial<Record<keyof RuleConfig, string>> = {};
  for (const key of Object.keys(DEFAULT_RULE_CONFIG) as (keyof RuleConfig)[]) {
    const val = raw[key];
    if (typeof val === 'string') {
      partial[key] = val;
    } else if (val !== undefined) {
      return null;
    }
  }
  return sanitizeRuleConfig(partial, DEFAULT_RULE_CONFIG);
}

function validateSessionDraft(raw: unknown): SessionDraft | null {
  if (!isPlainObject(raw)) return null;
  if (raw.mode !== 'new' && raw.mode !== 'edit' && raw.mode !== 'view') {
    return null;
  }
  if (
    !isNonEmptyString(raw.session_id) ||
    !isNonEmptyString(raw.date) ||
    !Array.isArray(raw.participant_ids) ||
    raw.participant_ids.length < 4 ||
    !raw.participant_ids.every(isNonEmptyString) ||
    !Array.isArray(raw.games) ||
    !isPlainObject(raw.chips)
  ) {
    return null;
  }

  const ruleSnapshot = validateRuleSnapshotObject(raw.rule_snapshot);
  if (!ruleSnapshot) return null;

  const games: DraftGame[] = [];
  for (const gameItem of raw.games) {
    const validatedGame = validateDraftGame(gameItem);
    if (!validatedGame) return null;
    games.push(validatedGame);
  }

  const chips: Record<string, number> = {};
  for (const [playerId, chipVal] of Object.entries(raw.chips)) {
    if (!isNonEmptyString(playerId) || !isFiniteInteger(chipVal)) {
      return null;
    }
    chips[playerId] = normalizeZero(chipVal);
  }

  if (
    raw.revision !== undefined &&
    (!isFiniteInteger(raw.revision) || raw.revision < 0)
  ) {
    return null;
  }

  return {
    mode: raw.mode,
    session_id: raw.session_id,
    date: raw.date,
    participant_ids: [...raw.participant_ids],
    rule_snapshot: ruleSnapshot,
    games,
    chips,
    ...(raw.revision !== undefined ? { revision: raw.revision } : {}),
  };
}

function validatePersistedEnvelope(raw: unknown): PersistedDraftEnvelope | null {
  if (!isPlainObject(raw)) return null;
  if (raw.version !== 2) return null;
  if (raw.storage_mode !== 'gas' && raw.storage_mode !== 'local') return null;
  if (typeof raw.gas_url !== 'string') return null;
  if (raw.storage_mode === 'gas' && raw.gas_url.trim() === '') return null;
  if (raw.storage_mode === 'local' && raw.gas_url !== '') return null;
  if (
    !isNonEmptyString(raw.session_id) ||
    !isFiniteInteger(raw.revision) ||
    raw.revision < 1 ||
    !isFiniteNumber(raw.updated_at)
  ) {
    return null;
  }

  const draft = validateSessionDraft(raw.draft);
  if (!draft || draft.mode !== 'new' || draft.session_id !== raw.session_id) {
    return null;
  }

  return {
    version: 2,
    storage_mode: raw.storage_mode,
    gas_url: raw.gas_url.trim(),
    session_id: raw.session_id,
    revision: raw.revision,
    updated_at: raw.updated_at,
    draft: {
      ...draft,
      revision: raw.revision,
    },
  };
}

function getDraftStorageKey(target: DraftStorageTarget): string {
  const normalized = normalizeDraftTarget(target);
  return normalized.storage_mode === 'local'
    ? `${LS_DRAFT_NEW_PREFIX}local`
    : `${LS_DRAFT_NEW_PREFIX}gas:${encodeURIComponent(normalized.gas_url)}`;
}

interface StoredDraftEntry {
  key: string;
  updatedAt: number;
  envelope: PersistedDraftEnvelope;
}

function listStoredDraftEntries(): StoredDraftEntry[] {
  const entries: StoredDraftEntry[] = [];
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LS_DRAFT_NEW_PREFIX)) {
        keys.push(k);
      }
    }
  } catch {
    return entries;
  }

  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      const envelope = validatePersistedEnvelope(parsed);
      if (envelope) {
        const expectedKey = getDraftStorageKey({
          mode: envelope.storage_mode,
          gasUrl: envelope.gas_url,
        });
        if (expectedKey === key) {
          entries.push({
            key,
            updatedAt: envelope.updated_at,
            envelope,
          });
          continue;
        }
      }
      const isUnknownNewerVersion =
        isPlainObject(parsed) &&
        typeof parsed.version === 'number' &&
        parsed.version > 2;
      if (!isUnknownNewerVersion) {
        localStorage.removeItem(key);
      }
    } catch {
      try {
        localStorage.removeItem(key);
      } catch {
        // Ignore cleanup error
      }
    }
  }
  return entries;
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

function isUnknownNewerDraftVersion(parsed: unknown): boolean {
  return (
    isPlainObject(parsed) &&
    typeof parsed.version === 'number' &&
    parsed.version > 2
  );
}

function doesRawDraftMatchTarget(
  parsed: Record<string, unknown>,
  normalized: { storage_mode: StorageMode; gas_url: string }
): boolean {
  if (parsed.storage_mode !== normalized.storage_mode) return false;
  if (normalized.storage_mode === 'local') {
    return parsed.gas_url === '' || parsed.gas_url === undefined;
  }
  return (
    typeof parsed.gas_url === 'string' &&
    parsed.gas_url.trim() === normalized.gas_url
  );
}

function listEvictableFallbackEntries(
  excludeKey: string
): Array<{ key: string; updatedAt: number }> {
  const candidates: Array<{ key: string; updatedAt: number }> =
    listStoredDraftEntries()
      .filter((entry) => entry.key !== excludeKey)
      .map((entry) => ({ key: entry.key, updatedAt: entry.updatedAt }));

  try {
    const legacyRaw = localStorage.getItem(LS_DRAFT_NEW);
    if (legacyRaw) {
      const parsed: unknown = JSON.parse(legacyRaw);
      const envelope = validatePersistedEnvelope(parsed);
      if (envelope) {
        const legacyKey = getDraftStorageKey({
          mode: envelope.storage_mode,
          gasUrl: envelope.gas_url,
        });
        if (legacyKey !== excludeKey) {
          candidates.push({
            key: LS_DRAFT_NEW,
            updatedAt: envelope.updated_at,
          });
        }
      } else if (!isUnknownNewerDraftVersion(parsed)) {
        candidates.push({ key: LS_DRAFT_NEW, updatedAt: 0 });
      }
    }
  } catch {
    // Ignore malformed legacy entry during fallback check
  }

  return candidates.sort((a, b) => a.updatedAt - b.updatedAt);
}

function rollbackRemovedDrafts(
  backups: Array<{ key: string; raw: string }>
): void {
  for (let i = backups.length - 1; i >= 0; i--) {
    try {
      localStorage.setItem(backups[i].key, backups[i].raw);
    } catch {
      // Best-effort rollback
    }
  }
}

function saveDraftWithLimitAndRollback(
  targetKey: string,
  serializedEnvelope: string
): void {
  const removedBackups: Array<{ key: string; raw: string }> = [];
  const evictedKeys = new Set<string>();

  const tryRemoveWithBackup = (key: string): boolean => {
    if (evictedKeys.has(key)) return false;
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return false;
      localStorage.removeItem(key);
      removedBackups.push({ key, raw });
      evictedKeys.add(key);
      return true;
    } catch {
      return false;
    }
  };

  try {
    const others = listStoredDraftEntries()
      .filter((entry) => entry.key !== targetKey)
      .sort((a, b) => a.updatedAt - b.updatedAt);

    while (others.length >= MAX_SAVED_DRAFTS) {
      const oldest = others.shift();
      if (!oldest) break;
      if (!tryRemoveWithBackup(oldest.key)) {
        break;
      }
    }

    try {
      localStorage.setItem(targetKey, serializedEnvelope);
      return;
    } catch (err) {
      if (!isQuotaExceededError(err)) {
        rollbackRemovedDrafts(removedBackups);
        throw err;
      }

      const fallbackCandidates = listEvictableFallbackEntries(targetKey);
      for (const candidate of fallbackCandidates) {
        if (!tryRemoveWithBackup(candidate.key)) {
          continue;
        }
        try {
          localStorage.setItem(targetKey, serializedEnvelope);
          return;
        } catch (retryErr) {
          if (!isQuotaExceededError(retryErr)) {
            rollbackRemovedDrafts(removedBackups);
            throw retryErr;
          }
        }
      }

      rollbackRemovedDrafts(removedBackups);
      throw err;
    }
  } catch (err) {
    rollbackRemovedDrafts(removedBackups);
    throw err;
  }
}

export function getSavedGasUrl(): string {
  return localStorage.getItem(LS_GAS_URL) ?? '';
}

export function setSavedGasUrl(url: string): void {
  const trimmed = url.trim();
  const prevGasUrl = localStorage.getItem(LS_GAS_URL);
  localStorage.setItem(LS_GAS_URL, trimmed);
  try {
    localStorage.setItem(LS_STORAGE_MODE, 'gas');
  } catch (err) {
    try {
      if (prevGasUrl === null) {
        localStorage.removeItem(LS_GAS_URL);
      } else {
        localStorage.setItem(LS_GAS_URL, prevGasUrl);
      }
    } catch {
      // Ignore rollback error
    }
    throw err;
  }
}

export function getStorageMode(): StorageMode | null {
  const mode = localStorage.getItem(LS_STORAGE_MODE);
  if (mode === 'gas' || mode === 'local') return mode;
  if (getSavedGasUrl()) return 'gas';
  return null;
}

export function setStorageMode(mode: StorageMode): void {
  localStorage.setItem(LS_STORAGE_MODE, mode);
}

function parseAndValidateDraftRaw(
  raw: string,
  storageKey: string
): { envelope: PersistedDraftEnvelope | null; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore cleanup error
    }
    return {
      envelope: null,
      error:
        '保存されていた未確定の対局データ（下書き）が破損していたため復元しませんでした。',
    };
  }

  const envelope = validatePersistedEnvelope(parsed);
  if (!envelope) {
    const isUnknownNewerVersion =
      isPlainObject(parsed) &&
      typeof parsed.version === 'number' &&
      parsed.version > 2;
    if (!isUnknownNewerVersion) {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // Ignore cleanup error
      }
    }
    return {
      envelope: null,
      error: isUnknownNewerVersion
        ? '新しいバージョンのアプリで保存された未確定の対局データがあるため復元しませんでした。ページを再読み込みして最新版をご利用ください。'
        : '保存されていた未確定の対局データ（下書き）の形式が不正なため復元しませんでした。',
    };
  }

  return { envelope };
}

export function getNewSessionDraft(
  target: DraftStorageTarget
): RestoreDraftResult {
  const normalized = normalizeDraftTarget(target);
  const targetKey = getDraftStorageKey(target);

  let raw: string | null = null;
  let legacyRaw: string | null = null;
  try {
    raw = localStorage.getItem(targetKey);
    legacyRaw = localStorage.getItem(LS_DRAFT_NEW);
  } catch {
    return {
      draft: null,
      error:
        '未確定の対局データ（下書き）の読み込み中にストレージアクセスエラーが発生しました。',
    };
  }

  let targetEnvelope: PersistedDraftEnvelope | null = null;
  let targetError: string | undefined;
  if (raw) {
    const parsed = parseAndValidateDraftRaw(raw, targetKey);
    targetEnvelope = parsed.envelope;
    targetError = parsed.error;
  }

  let legacyEnvelope: PersistedDraftEnvelope | null = null;
  let legacyError: string | undefined;
  if (legacyRaw) {
    const parsed = parseAndValidateDraftRaw(legacyRaw, LS_DRAFT_NEW);
    legacyEnvelope = parsed.envelope;
    legacyError = parsed.error;
  }

  const targetMatches =
    targetEnvelope !== null &&
    targetEnvelope.storage_mode === normalized.storage_mode &&
    targetEnvelope.gas_url === normalized.gas_url;
  const legacyMatches =
    legacyEnvelope !== null &&
    legacyEnvelope.storage_mode === normalized.storage_mode &&
    legacyEnvelope.gas_url === normalized.gas_url;

  if (targetMatches && legacyMatches && targetEnvelope && legacyEnvelope) {
    const useLegacy =
      legacyEnvelope.session_id === targetEnvelope.session_id
        ? legacyEnvelope.revision > targetEnvelope.revision
        : legacyEnvelope.updated_at > targetEnvelope.updated_at;
    return { draft: useLegacy ? legacyEnvelope.draft : targetEnvelope.draft };
  }

  if (targetMatches && targetEnvelope) {
    return { draft: targetEnvelope.draft };
  }

  if (legacyMatches && legacyEnvelope && legacyRaw) {
    // Opportunistic migration only when targetKey is empty, under draft limit, and no other drafts are evicted
    try {
      if (!raw) {
        const otherCount = listStoredDraftEntries().filter(
          (entry) => entry.key !== targetKey
        ).length;
        if (otherCount < MAX_SAVED_DRAFTS) {
          localStorage.setItem(targetKey, legacyRaw);
          localStorage.removeItem(LS_DRAFT_NEW);
        }
      }
    } catch {
      // Leave LS_DRAFT_NEW intact without evicting any other destination's draft
    }
    return { draft: legacyEnvelope.draft };
  }

  if (targetError) {
    return { draft: null, error: targetError };
  }
  if (legacyRaw && !legacyEnvelope && legacyError) {
    try {
      const parsedLegacy: unknown = JSON.parse(legacyRaw);
      if (
        isUnknownNewerDraftVersion(parsedLegacy) &&
        doesRawDraftMatchTarget(parsedLegacy as Record<string, unknown>, normalized)
      ) {
        return { draft: null, error: legacyError };
      }
    } catch {
      // Ignore unparseable legacy error when unrelated
    }
  }

  return { draft: null };
}

export function saveNewSessionDraft(
  draft: SessionDraft,
  target: DraftStorageTarget
): SaveDraftResult {
  const normalized = normalizeDraftTarget(target);
  const targetKey = getDraftStorageKey(target);
  const expectedPrevRevision = draft.revision ?? 0;
  let conflictWarning: string | undefined;
  let baseRevision = expectedPrevRevision;

  for (const candidateKey of [targetKey, LS_DRAFT_NEW]) {
    try {
      const raw = localStorage.getItem(candidateKey);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);

      if (isUnknownNewerDraftVersion(parsed)) {
        const matchesThisTarget =
          candidateKey === targetKey ||
          (isPlainObject(parsed) && doesRawDraftMatchTarget(parsed, normalized));
        if (matchesThisTarget) {
          return {
            draft: { ...draft },
            saved: false,
            error:
              '新しいバージョンのアプリで保存された未確定の対局データがあるため上書き保存しませんでした。ページを再読み込みして最新版をご利用ください。',
          };
        }
        continue;
      }

      const existing = validatePersistedEnvelope(parsed);
      if (
        existing &&
        existing.storage_mode === normalized.storage_mode &&
        existing.gas_url === normalized.gas_url &&
        existing.session_id === draft.session_id
      ) {
        if (existing.revision > baseRevision) {
          baseRevision = existing.revision;
        }
        if (existing.revision > expectedPrevRevision) {
          conflictWarning =
            '別のタブでも同じ対局の下書きが更新されています。内容の競合にご注意ください。';
        }
      }
    } catch {
      // Ignore pre-read issues on non-v3 entries
    }
  }

  const nextRevision = baseRevision + 1;
  const nextDraft: SessionDraft = {
    ...draft,
    revision: nextRevision,
  };

  const envelope: PersistedDraftEnvelope = {
    version: 2,
    storage_mode: normalized.storage_mode,
    gas_url: normalized.gas_url,
    session_id: nextDraft.session_id,
    revision: nextRevision,
    updated_at: Date.now(),
    draft: nextDraft,
  };

  try {
    saveDraftWithLimitAndRollback(targetKey, JSON.stringify(envelope));

    try {
      const legacyRaw = localStorage.getItem(LS_DRAFT_NEW);
      if (legacyRaw) {
        const legacyParsed: unknown = JSON.parse(legacyRaw);
        if (!isUnknownNewerDraftVersion(legacyParsed)) {
          const legacyEnv = validatePersistedEnvelope(legacyParsed);
          if (
            legacyEnv &&
            legacyEnv.storage_mode === normalized.storage_mode &&
            legacyEnv.gas_url === normalized.gas_url &&
            (legacyEnv.session_id !== nextDraft.session_id ||
              legacyEnv.revision <= nextRevision)
          ) {
            localStorage.removeItem(LS_DRAFT_NEW);
          }
        }
      }
    } catch {
      // Ignore legacy key cleanup issues
    }

    return {
      draft: nextDraft,
      saved: true,
      conflictWarning,
    };
  } catch {
    return {
      draft: { ...draft },
      saved: false,
      conflictWarning,
      error:
        'ブラウザへの一時バックアップ保存に失敗しました（画面上の入力は継続できますが、再読み込みすると失われる可能性があります）。',
    };
  }
}

export function clearNewSessionDraft(expected?: {
  sessionId: string;
  revision?: number;
  target?: DraftStorageTarget;
}): ClearDraftResult {
  try {
    if (!expected) {
      for (const entry of listStoredDraftEntries()) {
        localStorage.removeItem(entry.key);
      }
      localStorage.removeItem(LS_DRAFT_NEW);
      return { cleared: true, reason: 'cleared' };
    }

    const candidateKeys = expected.target
      ? [getDraftStorageKey(expected.target), LS_DRAFT_NEW]
      : [LS_DRAFT_NEW];

    const matchingSessionCopies: Array<{
      storageKey: string;
      revision: number;
    }> = [];
    let sawUnrelatedMismatch: ClearDraftResult['reason'] | null = null;

    for (const storageKey of candidateKeys) {
      const raw = localStorage.getItem(storageKey);
      if (!raw) continue;

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        if (!sawUnrelatedMismatch) {
          sawUnrelatedMismatch = 'invalid';
        }
        continue;
      }
      const envelope = validatePersistedEnvelope(parsed);
      if (!envelope) {
        if (!sawUnrelatedMismatch) {
          sawUnrelatedMismatch = 'invalid';
        }
        continue;
      }
      if (expected.target) {
        const normalized = normalizeDraftTarget(expected.target);
        if (
          envelope.storage_mode !== normalized.storage_mode ||
          envelope.gas_url !== normalized.gas_url
        ) {
          if (
            !sawUnrelatedMismatch ||
            sawUnrelatedMismatch === 'invalid'
          ) {
            sawUnrelatedMismatch = 'mismatch_target';
          }
          continue;
        }
      }
      if (envelope.session_id !== expected.sessionId) {
        if (
          !sawUnrelatedMismatch ||
          sawUnrelatedMismatch === 'invalid' ||
          sawUnrelatedMismatch === 'mismatch_target'
        ) {
          sawUnrelatedMismatch = 'mismatch_session';
        }
        continue;
      }

      matchingSessionCopies.push({
        storageKey,
        revision: envelope.revision,
      });
    }

    if (matchingSessionCopies.length > 0) {
      if (typeof expected.revision !== 'number') {
        return { cleared: false, reason: 'mismatch_revision' };
      }
      const hasNewerRevision = matchingSessionCopies.some(
        (copy) => copy.revision > expected.revision!
      );
      if (hasNewerRevision) {
        return { cleared: false, reason: 'mismatch_revision' };
      }

      const hasExactMatch = matchingSessionCopies.some(
        (copy) => copy.revision === expected.revision
      );
      if (!hasExactMatch) {
        return { cleared: false, reason: 'mismatch_revision' };
      }

      for (const copy of matchingSessionCopies) {
        localStorage.removeItem(copy.storageKey);
      }
      return { cleared: true, reason: 'cleared' };
    }

    return {
      cleared: false,
      reason: sawUnrelatedMismatch ?? 'not_found',
    };
  } catch {
    return { cleared: false, reason: 'error' };
  }
}

export function clearEditSessionDraft(): void {
  try {
    localStorage.removeItem(LS_DRAFT_EDIT);
  } catch {
    // Ignore storage cleanup errors
  }
}

/**
 * ?gasUrl=... が付いている場合、接続先URLとGASモードのみ反映する。
 * 下書きは保存先ごとに復元対象が分離されているため、起動リンク処理では自動削除しない。
 */
export function applyQueryGasUrlOnStartup(): {
  applied: boolean;
  error?: string;
} {
  const params = new URLSearchParams(window.location.search);
  const queryGasUrl = params.get('gasUrl');
  if (!queryGasUrl) {
    return { applied: false };
  }
  const trimmed = queryGasUrl.trim();
  const check = validateGasUrl(trimmed);
  if (!check.valid) {
    return { applied: false, error: check.message };
  }
  setSavedGasUrl(trimmed);
  return { applied: true };
}

export function buildShareLink(gasUrl: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?gasUrl=${encodeURIComponent(gasUrl.trim())}`;
}

export function syncGasUrlToAddressBar(gasUrl: string): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('gasUrl', gasUrl.trim());
    window.history.replaceState(
      null,
      '',
      `${url.pathname}${url.search}${url.hash}`
    );
  } catch {
    // Ignore history errors in restricted environments
  }
}

export function clearGasUrlFromAddressBar(): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('gasUrl')) {
      url.searchParams.delete('gasUrl');
      window.history.replaceState(
        null,
        '',
        `${url.pathname}${url.search}${url.hash}`
      );
    }
  } catch {
    // Ignore history errors in restricted environments
  }
}

function isCompatibleApiVersion(
  serverVersion: string | undefined,
  requiredVersion: string
): boolean {
  if (!serverVersion) return false;
  const [sMajor, sMinor = 0] = serverVersion.split('.').map(Number);
  const [rMajor, rMinor = 0] = requiredVersion.split('.').map(Number);
  if (Number.isNaN(sMajor) || Number.isNaN(rMajor)) return false;
  return sMajor === rMajor && sMinor >= rMinor;
}

async function postGas<T>(
  gasUrl: string,
  payload: Record<string, unknown>
): Promise<T & { status: string; apiVersion?: string; message?: string }> {
  const res = await fetch(gasUrl.trim(), {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain',
    },
    body: JSON.stringify({
      ...payload,
      clientApiVersion: REQUIRED_API_VERSION,
    }),
  });

  if (!res.ok) {
    throw new Error(`通信エラーが発生しました（HTTP ${res.status}）。`);
  }

  const json = (await res.json()) as T & {
    status: string;
    apiVersion?: string;
    message?: string;
  };

  if (!json.apiVersion) {
    throw new Error(
      'APIバージョン情報が取得できません。正しいGAS WebアプリURLか確認してください。'
    );
  }
  if (!isCompatibleApiVersion(json.apiVersion, REQUIRED_API_VERSION)) {
    throw new Error(
      `GASのバージョンが一致しません（アプリ要求: v${REQUIRED_API_VERSION} / 接続先GAS: v${json.apiVersion}）。GASコードの更新をお願いします。`
    );
  }
  if (json.status !== 'ok') {
    throw new Error(json.message || 'GAS側でエラーが発生しました。');
  }

  return json;
}

// Local Browser Persistence Datastore (used when Google Sheets is unavailable)
function readLocalDb(): InitialDataPayload {
  try {
    const raw = localStorage.getItem(LS_LOCAL_DB);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<InitialDataPayload>;
      const settings =
        Array.isArray(parsed.settings) && parsed.settings.length > 0
          ? parsed.settings
          : ruleConfigToSettingsRows(DEFAULT_RULE_CONFIG);
      return {
        players: Array.isArray(parsed.players) ? parsed.players : [],
        daily_records: Array.isArray(parsed.daily_records)
          ? parsed.daily_records
          : [],
        game_details: Array.isArray(parsed.game_details)
          ? parsed.game_details
          : [],
        settings,
      };
    }
  } catch {
    // Fall through to clean initial state
  }
  const initial: InitialDataPayload = {
    players: [],
    daily_records: [],
    game_details: [],
    settings: ruleConfigToSettingsRows(DEFAULT_RULE_CONFIG),
  };
  localStorage.setItem(LS_LOCAL_DB, JSON.stringify(initial));
  return initial;
}

function writeLocalDb(db: InitialDataPayload): void {
  localStorage.setItem(LS_LOCAL_DB, JSON.stringify(db));
}

export async function testGasConnection(
  gasUrl: string
): Promise<{ apiVersion: string }> {
  const check = validateGasUrl(gasUrl);
  if (!check.valid) {
    throw new Error(check.message);
  }
  const res = await postGas<{ status: string }>(gasUrl, {
    action: 'testConnection',
  });
  return { apiVersion: res.apiVersion ?? REQUIRED_API_VERSION };
}

export async function fetchInitialData(
  mode: StorageMode,
  gasUrl: string
): Promise<InitialDataPayload> {
  if (mode === 'local') {
    const db = readLocalDb();
    // Ensure missing/invalid settings fallback
    const config = parseSettingsRowsToRuleConfig(db.settings);
    return {
      ...db,
      settings: ruleConfigToSettingsRows(config),
    };
  }
  const res = await postGas<InitialDataPayload>(gasUrl, {
    action: 'getInitialData',
  });
  const config = parseSettingsRowsToRuleConfig(res.settings ?? []);
  return {
    players: res.players ?? [],
    daily_records: res.daily_records ?? [],
    game_details: res.game_details ?? [],
    settings: ruleConfigToSettingsRows(config),
  };
}

export async function saveSettingsApi(
  mode: StorageMode,
  gasUrl: string,
  settings: SettingRow[]
): Promise<SettingRow[]> {
  if (mode === 'local') {
    const db = readLocalDb();
    const now = getNowTimestamp();
    const updated = settings.map((s) => ({ ...s, updated_at: now }));
    db.settings = updated;
    writeLocalDb(db);
    return updated;
  }
  const res = await postGas<{ settings: SettingRow[] }>(gasUrl, {
    action: 'saveSettings',
    settings: settings.map((s) => ({
      setting_key: s.setting_key,
      setting_value: s.setting_value,
    })),
  });
  return res.settings;
}

export async function savePlayersApi(
  mode: StorageMode,
  gasUrl: string,
  playersPayload: { player_id: string; name: string; is_active: boolean }[]
): Promise<Player[]> {
  if (mode === 'local') {
    const db = readLocalDb();
    const now = getNowTimestamp();
    const map = new Map(db.players.map((p) => [p.player_id, { ...p }]));

    let maxNum = db.players.reduce((max, p) => {
      const m = /^P(\d+)$/.exec(p.player_id);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);

    for (const item of playersPayload) {
      if (!item.player_id) {
        maxNum += 1;
        const newId = `P${String(maxNum).padStart(3, '0')}`;
        map.set(newId, {
          player_id: newId,
          name: item.name,
          is_active: item.is_active,
          created_at: now,
        });
      } else {
        const existing = map.get(item.player_id);
        if (existing) {
          existing.name = item.name;
          existing.is_active = item.is_active;
        }
      }
    }
    const nextPlayers = Array.from(map.values());
    db.players = nextPlayers;
    writeLocalDb(db);
    return nextPlayers;
  }

  const res = await postGas<{ players: Player[] }>(gasUrl, {
    action: 'savePlayers',
    players: playersPayload,
  });
  return res.players;
}

export async function saveSessionApi(
  mode: StorageMode,
  gasUrl: string,
  payload: {
    session_id: string;
    daily_records: DailyRecord[];
    game_details: GameDetail[];
  }
): Promise<{ skipped: boolean }> {
  const filteredDaily = payload.daily_records.filter(
    (r) => !(r.game_count === 0 && r.chip_diff === 0)
  );
  if (mode === 'local') {
    const db = readLocalDb();
    const exists =
      db.daily_records.some((r) => r.session_id === payload.session_id) ||
      db.game_details.some((g) => g.session_id === payload.session_id);
    if (exists) {
      return { skipped: true };
    }
    db.daily_records.push(...filteredDaily);
    db.game_details.push(...payload.game_details);
    writeLocalDb(db);
    return { skipped: false };
  }

  const res = await postGas<{ skipped?: boolean }>(gasUrl, {
    action: 'saveSession',
    session_id: payload.session_id,
    daily_records: filteredDaily,
    game_details: payload.game_details,
  });
  return { skipped: Boolean(res.skipped) };
}

export function extractSessionSnapshot(
  savedData: Pick<InitialDataPayload, 'daily_records' | 'game_details'>,
  sessionId: string
): SessionSnapshot {
  return {
    daily_records: savedData.daily_records.filter(
      (r) => r.session_id === sessionId
    ),
    game_details: savedData.game_details.filter(
      (g) => g.session_id === sessionId
    ),
  };
}

export function areSessionSnapshotsEqual(
  expected: SessionSnapshot,
  actual: SessionSnapshot
): boolean {
  const expectedDaily = expected.daily_records
    .filter((r) => !(r.game_count === 0 && r.chip_diff === 0))
    .slice()
    .sort((a, b) => a.player_id.localeCompare(b.player_id));
  const actualDaily = actual.daily_records
    .filter((r) => !(r.game_count === 0 && r.chip_diff === 0))
    .slice()
    .sort((a, b) => a.player_id.localeCompare(b.player_id));

  if (expectedDaily.length !== actualDaily.length) {
    return false;
  }

  for (let i = 0; i < expectedDaily.length; i++) {
    const exp = expectedDaily[i];
    const act = actualDaily[i];
    if (
      exp.session_id !== act.session_id ||
      exp.date !== act.date ||
      exp.player_id !== act.player_id ||
      exp.game_count !== act.game_count ||
      exp.chip_diff !== act.chip_diff ||
      exp.chip_point !== act.chip_point ||
      exp.total_point !== act.total_point
    ) {
      return false;
    }
    const expRule = parseRuleSnapshot(exp.rule_snapshot, DEFAULT_RULE_CONFIG);
    const actRule = parseRuleSnapshot(act.rule_snapshot, DEFAULT_RULE_CONFIG);
    if (JSON.stringify(expRule) !== JSON.stringify(actRule)) {
      return false;
    }
  }

  const sortDetails = (a: GameDetail, b: GameDetail) => {
    if (a.game_number !== b.game_number) {
      return a.game_number - b.game_number;
    }
    const windDiff = WINDS.indexOf(a.wind) - WINDS.indexOf(b.wind);
    if (windDiff !== 0) return windDiff;
    return a.player_id.localeCompare(b.player_id);
  };

  const expectedDetails = expected.game_details.slice().sort(sortDetails);
  const actualDetails = actual.game_details.slice().sort(sortDetails);

  if (expectedDetails.length !== actualDetails.length) {
    return false;
  }

  for (let i = 0; i < expectedDetails.length; i++) {
    const exp = expectedDetails[i];
    const act = actualDetails[i];
    if (
      exp.session_id !== act.session_id ||
      exp.date !== act.date ||
      exp.game_number !== act.game_number ||
      exp.player_id !== act.player_id ||
      exp.wind !== act.wind ||
      exp.raw_score !== act.raw_score ||
      exp.rank !== act.rank ||
      exp.is_tobi !== act.is_tobi ||
      exp.tobi_count !== act.tobi_count ||
      exp.is_yakitori !== act.is_yakitori ||
      exp.final_point !== act.final_point
    ) {
      return false;
    }
  }

  return true;
}

export function doesSessionMatchSavedData(
  savedData: InitialDataPayload,
  payload: {
    session_id: string;
    daily_records: DailyRecord[];
    game_details: GameDetail[];
  }
): boolean {
  const actual = extractSessionSnapshot(savedData, payload.session_id);
  return areSessionSnapshotsEqual(
    {
      daily_records: payload.daily_records,
      game_details: payload.game_details,
    },
    actual
  );
}

export async function updateSessionApi(
  mode: StorageMode,
  gasUrl: string,
  payload: {
    session_id: string;
    daily_records: DailyRecord[];
    game_details: GameDetail[];
  },
  expectedSnapshot: SessionSnapshot
): Promise<void> {
  if (!expectedSnapshot) {
    throw new Error(
      '更新前の基準データが取得できていないため更新できません。画面を再読込してください。'
    );
  }
  const filteredDaily = payload.daily_records.filter(
    (r) => !(r.game_count === 0 && r.chip_diff === 0)
  );
  if (mode === 'local') {
    const db = readLocalDb();
    const currentSnapshot = extractSessionSnapshot(db, payload.session_id);
    if (
      currentSnapshot.daily_records.length === 0 &&
      currentSnapshot.game_details.length === 0
    ) {
      throw new Error(
        '対象の対局データはすでに削除されているため更新できません。過去データ画面を再読込してください。'
      );
    }
    if (!areSessionSnapshotsEqual(expectedSnapshot, currentSnapshot)) {
      throw new Error(
        '他のタブによってこの対局データがすでに更新されています。過去データ画面を再読込して最新内容を確認してください。'
      );
    }
    db.daily_records = db.daily_records.filter(
      (r) => r.session_id !== payload.session_id
    );
    db.game_details = db.game_details.filter(
      (g) => g.session_id !== payload.session_id
    );
    db.daily_records.push(...filteredDaily);
    db.game_details.push(...payload.game_details);
    writeLocalDb(db);
    return;
  }

  await postGas(gasUrl, {
    action: 'updateSessionChecked',
    session_id: payload.session_id,
    daily_records: filteredDaily,
    game_details: payload.game_details,
    expected_snapshot: expectedSnapshot,
  });
}

export async function deleteSessionApi(
  mode: StorageMode,
  gasUrl: string,
  sessionId: string
): Promise<void> {
  if (mode === 'local') {
    const db = readLocalDb();
    db.daily_records = db.daily_records.filter(
      (r) => r.session_id !== sessionId
    );
    db.game_details = db.game_details.filter((g) => g.session_id !== sessionId);
    writeLocalDb(db);
    return;
  }

  await postGas(gasUrl, {
    action: 'deleteSession',
    session_id: sessionId,
  });
}
