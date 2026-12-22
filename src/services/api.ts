import { APP_CONFIG } from '../config/appConfig';
import { createDemoInitialData } from '../data/demoData';
import {
  DEFAULT_RULE_CONFIG,
  DailyRecord,
  DraftGame,
  GameDetail,
  InitialDataPayload,
  Player,
  RuleConfig,
  SessionDraft,
  SessionRecord,
  SettingRow,
  StorageMode,
  WINDS,
  Wind,
} from '../types/mahjong';
import {
  getNowTimestamp,
  normalizeZero,
  parseSettingsRowsToRuleConfig,
  ruleConfigToSettingsRows,
  sanitizeRuleConfig,
  validateMemo,
} from '../utils/mahjongCalc';

export const REQUIRED_API_VERSION = APP_CONFIG.requiredApiVersion;

/**
 * v3.0.0 許可 localStorage キー（全4種のみ。mj_active_tab_lock は useMultiTabLock が管理）
 */
const LS_GAS_URL = 'mj_gas_url';
const LS_WRITE_PASSCODE = 'mj_write_passcode';
const LS_DRAFT_NEW = 'mj_draft_new';

export type ApiErrorCode =
  | 'AUTH_FAILED'
  | 'AUTH_LOCKED'
  | 'WRITE_PASSCODE_NOT_CONFIGURED'
  | 'REVISION_CONFLICT'
  | 'NOT_FOUND'
  | 'SESSION_DELETED'
  | 'VERSION_MISMATCH'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'VALIDATION_ERROR'
  | string;

export class ApiError extends Error {
  code?: ApiErrorCode;
  apiVersion?: string;
  isVersionMismatch: boolean;
  isTimeout: boolean;
  isAborted: boolean;

  constructor(
    message: string,
    options?: {
      code?: ApiErrorCode;
      apiVersion?: string;
      isVersionMismatch?: boolean;
      isTimeout?: boolean;
      isAborted?: boolean;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = options?.code;
    this.apiVersion = options?.apiVersion;
    this.isVersionMismatch = Boolean(options?.isVersionMismatch);
    this.isTimeout = Boolean(options?.isTimeout);
    this.isAborted = Boolean(options?.isAborted);
  }
}

export function isApiAuthError(err: unknown): err is ApiError {
  return (
    err instanceof ApiError &&
    (err.code === 'AUTH_FAILED' ||
      err.code === 'WRITE_PASSCODE_NOT_CONFIGURED')
  );
}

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
  if (
    !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec(\?.*)?$/.test(url)
  ) {
    return {
      valid: false,
      message:
        'URL形式が正しくありません。https://script.google.com/macros/s/.../exec の形式で入力してください。',
    };
  }
  return { valid: true };
}

interface StoredPasscodePayload {
  gas_url: string;
  passcode: string;
}

export interface PersistedDraftEnvelope {
  /** localStorage 内部スキーマバージョン（アプリ／GASのSemVerとは別体系） */
  version: 3;
  gas_url: string;
  session_id: string;
  draft_revision: number;
  updated_at: number;
  draft: SessionDraft;
}

export type DraftStorageInspection =
  | { status: 'empty' }
  | { status: 'ok'; envelope: PersistedDraftEnvelope }
  | { status: 'unsupported_newer'; version: number; message: string }
  | { status: 'corrupted'; message: string; storageError?: boolean };

export interface RestoreDraftResult {
  draft: SessionDraft | null;
  error?: string;
  unsupportedNewer?: boolean;
}

export interface SaveDraftResult {
  draft: SessionDraft;
  saved: boolean;
  error?: string;
  unsupportedNewer?: boolean;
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
    !isFiniteInteger(raw.game_number) ||
    raw.game_number < 1 ||
    !isNonEmptyString(raw.player_id) ||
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
    game_number: raw.game_number,
    player_id: raw.player_id,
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

function validateRulesObject(raw: unknown): RuleConfig | null {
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
  if (raw.mode !== 'new') return null;
  if (
    !isNonEmptyString(raw.session_id) ||
    !isNonEmptyString(raw.date) ||
    typeof raw.memo !== 'string' ||
    !Array.isArray(raw.participant_ids) ||
    raw.participant_ids.length < 4 ||
    !raw.participant_ids.every(isNonEmptyString) ||
    !Array.isArray(raw.games) ||
    !isPlainObject(raw.chips)
  ) {
    return null;
  }

  const rules = validateRulesObject(raw.rules);
  if (!rules) return null;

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
    raw.draft_revision !== undefined &&
    (!isFiniteInteger(raw.draft_revision) || raw.draft_revision < 0)
  ) {
    return null;
  }

  return {
    mode: 'new',
    session_id: raw.session_id,
    date: raw.date,
    memo: raw.memo,
    participant_ids: [...raw.participant_ids],
    rules,
    games,
    chips,
    ...(raw.draft_revision !== undefined
      ? { draft_revision: raw.draft_revision }
      : {}),
  };
}

function validatePersistedEnvelope(
  raw: unknown
): PersistedDraftEnvelope | null {
  if (!isPlainObject(raw)) return null;
  if (raw.version !== 3) return null;
  if (typeof raw.gas_url !== 'string' || raw.gas_url.trim() === '') {
    return null;
  }
  if (
    !isNonEmptyString(raw.session_id) ||
    !isFiniteInteger(raw.draft_revision) ||
    raw.draft_revision < 1 ||
    !isFiniteNumber(raw.updated_at)
  ) {
    return null;
  }

  const draft = validateSessionDraft(raw.draft);
  if (!draft || draft.session_id !== raw.session_id) {
    return null;
  }

  return {
    version: 3,
    gas_url: raw.gas_url.trim(),
    session_id: raw.session_id,
    draft_revision: raw.draft_revision,
    updated_at: raw.updated_at,
    draft: {
      ...draft,
      draft_revision: raw.draft_revision,
    },
  };
}

// ============================================================
// localStorage 管理（mj_gas_url / mj_write_passcode / mj_draft_new）
// ============================================================

export function getSavedGasUrl(): string {
  try {
    return (localStorage.getItem(LS_GAS_URL) ?? '').trim();
  } catch {
    return '';
  }
}

export function setSavedGasUrl(url: string): void {
  localStorage.setItem(LS_GAS_URL, url.trim());
}

export function clearGasConnection(): void {
  try {
    localStorage.removeItem(LS_GAS_URL);
    localStorage.removeItem(LS_WRITE_PASSCODE);
    localStorage.removeItem(LS_DRAFT_NEW);
  } catch {
    // Ignore storage cleanup errors
  }
}

export function getSavedWritePasscode(gasUrl: string): string {
  const normalizedUrl = gasUrl.trim();
  if (!normalizedUrl) return '';
  try {
    const raw = localStorage.getItem(LS_WRITE_PASSCODE);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as Partial<StoredPasscodePayload>;
    if (
      isPlainObject(parsed) &&
      typeof parsed.gas_url === 'string' &&
      parsed.gas_url.trim() === normalizedUrl &&
      typeof parsed.passcode === 'string'
    ) {
      return parsed.passcode;
    }
    return '';
  } catch {
    return '';
  }
}

export function saveWritePasscode(gasUrl: string, passcode: string): void {
  const payload: StoredPasscodePayload = {
    gas_url: gasUrl.trim(),
    passcode,
  };
  localStorage.setItem(LS_WRITE_PASSCODE, JSON.stringify(payload));
}

export function clearWritePasscode(): void {
  try {
    localStorage.removeItem(LS_WRITE_PASSCODE);
  } catch {
    // Ignore cleanup errors
  }
}

export function clearWritePasscodeIfMatches(
  gasUrl: string,
  passcode: string
): boolean {
  const normalizedUrl = gasUrl.trim();
  if (!normalizedUrl || !passcode) return false;
  try {
    const raw = localStorage.getItem(LS_WRITE_PASSCODE);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<StoredPasscodePayload>;
    if (
      isPlainObject(parsed) &&
      typeof parsed.gas_url === 'string' &&
      parsed.gas_url.trim() === normalizedUrl &&
      typeof parsed.passcode === 'string' &&
      parsed.passcode === passcode
    ) {
      localStorage.removeItem(LS_WRITE_PASSCODE);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

const UNSUPPORTED_NEWER_DRAFT_MESSAGE =
  '新しいバージョンのアプリで保存された下書きがあるため、上書き・復元を行いませんでした。ページを再読み込みしてください。';

/**
 * mj_draft_new を副作用（削除）なしで検査し、4つの状態を返す。
 */
export function inspectNewDraftStorage(): DraftStorageInspection {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LS_DRAFT_NEW);
  } catch {
    return {
      status: 'corrupted',
      storageError: true,
      message:
        '未確定の対局データ（下書き）の読み込み中にストレージアクセスエラーが発生しました。',
    };
  }
  if (!raw) {
    return { status: 'empty' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'corrupted',
      message:
        '保存されていた未確定の対局データ（下書き）が破損していたため破棄しました。',
    };
  }

  const envelope = validatePersistedEnvelope(parsed);
  if (envelope) {
    return { status: 'ok', envelope };
  }

  if (
    isPlainObject(parsed) &&
    typeof parsed.version === 'number' &&
    Number.isFinite(parsed.version) &&
    parsed.version > 3
  ) {
    return {
      status: 'unsupported_newer',
      version: parsed.version,
      message: UNSUPPORTED_NEWER_DRAFT_MESSAGE,
    };
  }

  return {
    status: 'corrupted',
    message: '保存されていた下書きの形式が不正だったため破棄しました。',
  };
}

/**
 * 破損・旧形式の下書きのみ削除する（unsupported_newer / ok / empty / storageError は削除しない）。
 */
export function clearCorruptedNewDraft(): boolean {
  const insp = inspectNewDraftStorage();
  if (insp.status === 'corrupted' && !insp.storageError) {
    try {
      localStorage.removeItem(LS_DRAFT_NEW);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * mj_draft_new の正常な生エンベロープを読み取り専用で取得する（削除は行わない）。
 */
export function getRawNewDraftEnvelope(): PersistedDraftEnvelope | null {
  const insp = inspectNewDraftStorage();
  return insp.status === 'ok' ? insp.envelope : null;
}

export function hasAnyNewSessionDraft(): boolean {
  return getRawNewDraftEnvelope() !== null;
}

export function getNewSessionDraft(gasUrl: string): RestoreDraftResult {
  const normalizedUrl = gasUrl.trim();
  if (!normalizedUrl) {
    return { draft: null };
  }

  const insp = inspectNewDraftStorage();
  if (insp.status === 'empty') {
    return { draft: null };
  }
  if (insp.status === 'unsupported_newer') {
    return { draft: null, error: insp.message, unsupportedNewer: true };
  }
  if (insp.status === 'corrupted') {
    if (!insp.storageError) {
      clearCorruptedNewDraft();
    }
    return { draft: null, error: insp.message };
  }

  if (insp.envelope.gas_url !== normalizedUrl) {
    return { draft: null };
  }

  return { draft: insp.envelope.draft };
}

export function saveNewSessionDraft(
  draft: SessionDraft,
  gasUrl: string
): SaveDraftResult {
  const normalizedUrl = gasUrl.trim();
  if (!normalizedUrl || draft.mode !== 'new') {
    return { draft: { ...draft }, saved: false };
  }

  const insp = inspectNewDraftStorage();
  if (insp.status === 'unsupported_newer') {
    return {
      draft: { ...draft },
      saved: false,
      error: insp.message,
      unsupportedNewer: true,
    };
  }

  if (insp.status === 'ok') {
    const existing = insp.envelope;
    if (existing.gas_url !== normalizedUrl) {
      return {
        draft: { ...draft },
        saved: false,
        error:
          '別の接続先の下書きが保存されているため一時保存を中止しました。ページを再読み込みして確認してください。',
      };
    }
    if (existing.session_id !== draft.session_id) {
      return {
        draft: { ...draft },
        saved: false,
        error:
          '別の対局の下書きが既に保存されているため一時保存を中止しました。ページを再読み込みして確認してください。',
      };
    }
    if (existing.draft_revision > (draft.draft_revision ?? 0)) {
      return {
        draft: { ...draft },
        saved: false,
        error:
          'より新しい下書きが保存されているため一時保存を中止しました。ページを再読み込みして確認してください。',
      };
    }
  }

  const nextRevision = (draft.draft_revision ?? 0) + 1;

  const nextDraft: SessionDraft = {
    ...draft,
    mode: 'new',
    draft_revision: nextRevision,
  };

  const envelope: PersistedDraftEnvelope = {
    version: 3,
    gas_url: normalizedUrl,
    session_id: nextDraft.session_id,
    draft_revision: nextRevision,
    updated_at: Date.now(),
    draft: nextDraft,
  };

  try {
    localStorage.setItem(LS_DRAFT_NEW, JSON.stringify(envelope));
    return { draft: nextDraft, saved: true };
  } catch {
    return {
      draft: { ...draft },
      saved: false,
      error:
        'ブラウザへの下書き一時保存に失敗しました（画面上の入力は継続できます）。',
    };
  }
}

export function clearNewSessionDraft(): void {
  try {
    localStorage.removeItem(LS_DRAFT_NEW);
  } catch {
    // Ignore cleanup errors
  }
}

export function clearNewSessionDraftIfMatches(params: {
  gasUrl: string;
  sessionId: string;
  draftRevision?: number;
}): boolean {
  const normalizedUrl = params.gasUrl.trim();
  if (!normalizedUrl || !params.sessionId) return false;
  const insp = inspectNewDraftStorage();
  if (insp.status !== 'ok') return false;
  const env = insp.envelope;
  if (
    env.gas_url !== normalizedUrl ||
    env.session_id !== params.sessionId ||
    (params.draftRevision !== undefined &&
      env.draft_revision !== params.draftRevision)
  ) {
    return false;
  }
  try {
    localStorage.removeItem(LS_DRAFT_NEW);
    return true;
  } catch {
    return false;
  }
}

// ============================================================
// URL クエリ (?gasUrl=...) 管理
// ============================================================

export function readQueryGasUrl(): {
  hasParam: boolean;
  gasUrl: string;
  error?: string;
} {
  const params = new URLSearchParams(window.location.search);
  const queryGasUrl = params.get('gasUrl');
  if (!queryGasUrl) {
    return { hasParam: false, gasUrl: '' };
  }
  const trimmed = queryGasUrl.trim();
  const check = validateGasUrl(trimmed);
  if (!check.valid) {
    return { hasParam: true, gasUrl: '', error: check.message };
  }
  return { hasParam: true, gasUrl: trimmed };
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

// ============================================================
// 体験モード用インメモリデータストア（localStorage非使用）
// ============================================================

let memoryDemoDb: InitialDataPayload | null = null;

function getDemoDb(): InitialDataPayload {
  if (!memoryDemoDb) {
    memoryDemoDb = createDemoInitialData();
  }
  return memoryDemoDb;
}

export function resetDemoDb(): void {
  memoryDemoDb = createDemoInitialData();
}

function cloneDemoData(data: InitialDataPayload): InitialDataPayload {
  return {
    players: data.players.map((p) => ({ ...p })),
    sessions: data.sessions.map((s) => ({ ...s })),
    daily_records: data.daily_records.map((d) => ({ ...d })),
    game_details: data.game_details.map((g) => ({ ...g })),
    settings: data.settings.map((s) => ({ ...s })),
    writePasscodeConfigured: true,
  };
}

// ============================================================
// GAS API 通信
// ============================================================

function parseSemverMajor(version: string | undefined): number | null {
  if (!version || typeof version !== 'string') return null;
  const trimmed = version.trim();
  const match = /^(\d+)(?:\.\d+){0,2}$/.exec(trimmed);
  if (!match) return null;
  const major = Number(match[1]);
  return Number.isSafeInteger(major) ? major : null;
}

function isCompatibleApiVersion(
  serverVersion: string | undefined,
  requiredVersion: string
): boolean {
  const serverMajor = parseSemverMajor(serverVersion);
  const requiredMajor = parseSemverMajor(requiredVersion);
  if (serverMajor === null || requiredMajor === null) return false;
  return serverMajor === requiredMajor;
}

interface PostGasOptions {
  isWrite: boolean;
  signal?: AbortSignal;
}

interface GasBaseResponse {
  status: string;
  apiVersion?: string;
  code?: string;
  message?: string;
}

async function postGas<T>(
  gasUrl: string,
  payload: Record<string, unknown>,
  options: PostGasOptions
): Promise<T & GasBaseResponse> {
  const timeoutMs = options.isWrite
    ? APP_CONFIG.apiTimeoutWriteMs
    : APP_CONFIG.apiTimeoutReadMs;
  const controller = new AbortController();
  let timedOut = false;

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };
  if (options.signal) {
    if (options.signal.aborted) {
      window.clearTimeout(timer);
      throw new ApiError('リクエストがキャンセルされました。', {
        code: 'ABORTED',
        isAborted: true,
      });
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(gasUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
      },
      body: JSON.stringify({
        ...payload,
        clientApiVersion: REQUIRED_API_VERSION,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new ApiError(`通信エラーが発生しました（HTTP ${res.status}）。`);
    }

    const json = (await res.json()) as T & GasBaseResponse;

    if (!json.apiVersion) {
      throw new ApiError(
        'APIバージョン情報が取得できません。正しいGAS WebアプリURLか確認してください。',
        { code: 'VERSION_MISMATCH', isVersionMismatch: true }
      );
    }
    if (!isCompatibleApiVersion(json.apiVersion, REQUIRED_API_VERSION)) {
      const appMajor = parseSemverMajor(REQUIRED_API_VERSION);
      const serverMajor = parseSemverMajor(json.apiVersion);
      const detail =
        appMajor !== null && serverMajor !== null
          ? `アプリ: v${appMajor}.x.x / 接続先GAS: v${serverMajor}.x.x`
          : `アプリ: v${REQUIRED_API_VERSION} / 接続先GAS: v${json.apiVersion}`;
      throw new ApiError(
        `GASのメジャーバージョンが一致しません（${detail}）。GASコードの更新をお願いします。`,
        {
          code: 'VERSION_MISMATCH',
          apiVersion: json.apiVersion,
          isVersionMismatch: true,
        }
      );
    }
    if (json.status !== 'ok') {
      throw new ApiError(json.message || 'GAS側でエラーが発生しました。', {
        code: json.code,
        apiVersion: json.apiVersion,
      });
    }

    return json;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (timedOut) {
      const message = options.isWrite
        ? `通信がタイムアウトしました（${Math.round(timeoutMs / 1000)}秒）。サーバー側で保存が完了している可能性があるため、最新のデータを確認してから再実行してください。`
        : `通信がタイムアウトしました（${Math.round(timeoutMs / 1000)}秒）。ネットワーク環境を確認して再試行してください。`;
      throw new ApiError(message, { code: 'TIMEOUT', isTimeout: true });
    }
    if (options.signal?.aborted) {
      throw new ApiError('リクエストがキャンセルされました。', {
        code: 'ABORTED',
        isAborted: true,
      });
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('通信がキャンセルされました。', {
        code: 'ABORTED',
        isAborted: true,
      });
    }
    throw new ApiError(
      err instanceof Error ? err.message : '通信エラーが発生しました。'
    );
  } finally {
    window.clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

// ============================================================
// API メソッド（全8アクション）
// ============================================================

export async function testGasConnection(
  gasUrl: string,
  signal?: AbortSignal
): Promise<{ apiVersion: string; writePasscodeConfigured: boolean }> {
  const check = validateGasUrl(gasUrl);
  if (!check.valid) {
    throw new ApiError(check.message || 'GAS URLが不正です。', {
      code: 'VALIDATION_ERROR',
    });
  }
  const res = await postGas<{
    status: string;
    writePasscodeConfigured?: boolean;
  }>(gasUrl, { action: 'testConnection' }, { isWrite: false, signal });
  return {
    apiVersion: res.apiVersion ?? REQUIRED_API_VERSION,
    writePasscodeConfigured: Boolean(res.writePasscodeConfigured),
  };
}

export async function verifyPasscodeApi(
  gasUrl: string,
  writePasscode: string,
  signal?: AbortSignal
): Promise<{ apiVersion: string }> {
  const check = validateGasUrl(gasUrl);
  if (!check.valid) {
    throw new ApiError(check.message || 'GAS URLが不正です。', {
      code: 'VALIDATION_ERROR',
    });
  }
  const res = await postGas<{ status: string }>(
    gasUrl,
    {
      action: 'verifyPasscode',
      writePasscode,
    },
    { isWrite: false, signal }
  );
  return { apiVersion: res.apiVersion ?? REQUIRED_API_VERSION };
}

export async function fetchInitialData(
  mode: StorageMode,
  gasUrl: string,
  signal?: AbortSignal
): Promise<InitialDataPayload> {
  if (mode === 'demo') {
    const cloned = cloneDemoData(getDemoDb());
    const config = parseSettingsRowsToRuleConfig(cloned.settings);
    return {
      ...cloned,
      settings: ruleConfigToSettingsRows(config),
    };
  }

  const res = await postGas<Partial<InitialDataPayload>>(
    gasUrl,
    { action: 'getInitialData' },
    { isWrite: false, signal }
  );

  // Settings は GAS から生値が返るため、アプリ側で欠損・不正値をデフォルト値へフォールバック
  const rawSettings = Array.isArray(res.settings)
    ? res.settings.filter(
        (s) =>
          isPlainObject(s) &&
          typeof s.setting_key === 'string' &&
          s.setting_key !== 'write_passcode'
      )
    : [];
  const config = parseSettingsRowsToRuleConfig(rawSettings);

  return {
    players: Array.isArray(res.players) ? res.players : [],
    sessions: Array.isArray(res.sessions) ? res.sessions : [],
    daily_records: Array.isArray(res.daily_records) ? res.daily_records : [],
    game_details: Array.isArray(res.game_details) ? res.game_details : [],
    settings: ruleConfigToSettingsRows(config),
    writePasscodeConfigured: res.writePasscodeConfigured,
  };
}

export async function saveSettingsApi(
  mode: StorageMode,
  gasUrl: string,
  writePasscode: string,
  settings: SettingRow[]
): Promise<SettingRow[]> {
  const filtered = settings.filter((s) => s.setting_key !== 'write_passcode');
  if (mode === 'demo') {
    const db = getDemoDb();
    const now = getNowTimestamp();
    const updated = filtered.map((s) => ({ ...s, updated_at: now }));
    db.settings = updated;
    return updated.map((s) => ({ ...s }));
  }
  const res = await postGas<{ settings: SettingRow[] }>(
    gasUrl,
    {
      action: 'saveSettings',
      writePasscode,
      settings: filtered.map((s) => ({
        setting_key: s.setting_key,
        setting_value: s.setting_value,
      })),
    },
    { isWrite: true }
  );
  return res.settings;
}

export async function savePlayersApi(
  mode: StorageMode,
  gasUrl: string,
  writePasscode: string,
  playersPayload: { player_id: string; name: string; is_active: boolean }[]
): Promise<Player[]> {
  if (mode === 'demo') {
    const db = getDemoDb();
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
    return nextPlayers.map((p) => ({ ...p }));
  }

  const res = await postGas<{ players: Player[] }>(
    gasUrl,
    {
      action: 'savePlayers',
      writePasscode,
      players: playersPayload,
    },
    { isWrite: true }
  );
  return res.players;
}

export async function saveSessionApi(
  mode: StorageMode,
  gasUrl: string,
  writePasscode: string,
  payload: {
    session_id: string;
    session: Omit<SessionRecord, 'revision' | 'created_at' | 'updated_at'>;
    daily_records: DailyRecord[];
    game_details: GameDetail[];
  }
): Promise<{ skipped: boolean }> {
  const memoErr = validateMemo(payload.session.memo);
  if (memoErr) {
    throw new ApiError(memoErr, { code: 'VALIDATION_ERROR' });
  }
  const filteredDaily = payload.daily_records.filter(
    (r) => !(r.game_count === 0 && r.chip_diff === 0)
  );
  if (mode === 'demo') {
    const db = getDemoDb();
    const exists = db.sessions.some((s) => s.session_id === payload.session_id);
    if (exists) {
      return { skipped: true };
    }
    const now = getNowTimestamp();
    db.sessions.push({
      ...payload.session,
      revision: 1,
      created_at: now,
      updated_at: now,
    });
    db.daily_records.push(...filteredDaily.map((r) => ({ ...r })));
    db.game_details.push(...payload.game_details.map((g) => ({ ...g })));
    return { skipped: false };
  }

  const res = await postGas<{ skipped?: boolean }>(
    gasUrl,
    {
      action: 'saveSession',
      writePasscode,
      session_id: payload.session_id,
      session: payload.session,
      daily_records: filteredDaily,
      game_details: payload.game_details,
    },
    { isWrite: true }
  );
  return { skipped: Boolean(res.skipped) };
}

/**
 * 過去対局データの更新（B案：最小ペイロード）。
 * date / ルール12列 / created_at は送信せず、サーバー側で既存値を維持する。
 */
export async function updateSessionApi(
  mode: StorageMode,
  gasUrl: string,
  writePasscode: string,
  payload: {
    session_id: string;
    expected_revision: number;
    memo: string;
    daily_records: DailyRecord[];
    game_details: GameDetail[];
  }
): Promise<{ revision: number; updated_at: string }> {
  const memoErr = validateMemo(payload.memo);
  if (memoErr) {
    throw new ApiError(memoErr, { code: 'VALIDATION_ERROR' });
  }
  if (!Number.isSafeInteger(payload.expected_revision) || payload.expected_revision < 1) {
    throw new ApiError(
      '更新前のバージョン番号（revision）が取得できていないため更新できません。過去データ画面を再読込してください。',
      { code: 'VALIDATION_ERROR' }
    );
  }
  const filteredDaily = payload.daily_records.filter(
    (r) => !(r.game_count === 0 && r.chip_diff === 0)
  );

  if (mode === 'demo') {
    const db = getDemoDb();
    const target = db.sessions.find((s) => s.session_id === payload.session_id);
    if (!target) {
      throw new ApiError(
        '対象の対局データはすでに削除されているため更新できません。過去データ画面を再読込してください。',
        { code: 'NOT_FOUND' }
      );
    }
    if (target.revision !== payload.expected_revision) {
      throw new ApiError(
        '他の端末やタブでこの対局データが更新されています。過去データ画面を再読込して最新内容を確認してください。',
        { code: 'REVISION_CONFLICT' }
      );
    }
    const now = getNowTimestamp();
    target.memo = payload.memo;
    target.revision += 1;
    target.updated_at = now;
    db.daily_records = db.daily_records
      .filter((r) => r.session_id !== payload.session_id)
      .concat(filteredDaily.map((r) => ({ ...r })));
    db.game_details = db.game_details
      .filter((g) => g.session_id !== payload.session_id)
      .concat(payload.game_details.map((g) => ({ ...g })));
    return { revision: target.revision, updated_at: now };
  }

  const res = await postGas<{ revision?: number; updated_at?: string }>(
    gasUrl,
    {
      action: 'updateSessionChecked',
      writePasscode,
      session_id: payload.session_id,
      expected_revision: payload.expected_revision,
      memo: payload.memo,
      daily_records: filteredDaily,
      game_details: payload.game_details,
    },
    { isWrite: true }
  );
  return {
    revision: res.revision ?? payload.expected_revision + 1,
    updated_at: res.updated_at ?? getNowTimestamp(),
  };
}

export async function deleteSessionApi(
  mode: StorageMode,
  gasUrl: string,
  writePasscode: string,
  sessionId: string
): Promise<void> {
  if (mode === 'demo') {
    const db = getDemoDb();
    db.sessions = db.sessions.filter((s) => s.session_id !== sessionId);
    db.daily_records = db.daily_records.filter(
      (r) => r.session_id !== sessionId
    );
    db.game_details = db.game_details.filter((g) => g.session_id !== sessionId);
    return;
  }

  await postGas(
    gasUrl,
    {
      action: 'deleteSession',
      writePasscode,
      session_id: sessionId,
    },
    { isWrite: true }
  );
}
