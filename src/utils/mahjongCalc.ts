import { APP_CONFIG } from '../config/appConfig';
import {
  DEFAULT_RULE_CONFIG,
  DailyRecord,
  GameDetail,
  POINTS_PATTERNS,
  Player,
  PointsPatternKey,
  RuleConfig,
  SessionDraft,
  SessionRecord,
  SettingRow,
  UMA_PATTERNS,
  UmaPatternKey,
  WINDS,
  Wind,
} from '../types/mahjong';

export function normalizeZero(value: number): number {
  return Object.is(value, -0) || value === 0 ? 0 : value;
}

export function formatPoint(value: number): string {
  const n = normalizeZero(value);
  if (n > 0) return `+${n}`;
  return String(n);
}

export function formatNumber(value: number): string {
  return value.toLocaleString('ja-JP');
}

export function getTodayYYYYMMDD(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}/${m}/${d}`;
}

export function toInputDateValue(slashDate: string): string {
  return slashDate.replaceAll('/', '-');
}

export function toSlashDateValue(inputDate: string): string {
  return inputDate.replaceAll('-', '/');
}

export function getNowTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${y}/${m}/${d} ${hh}:${mm}:${ss}`;
}

export function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `S-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 対局者名用文字数カウント：半角=1、全角=2（最大16）
 */
export function getHalfWidthLength(text: string): number {
  let len = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xff61 && code <= 0xff9f)) {
      len += 1;
    } else {
      len += 2;
    }
  }
  return len;
}

/**
 * セッションメモ用文字数カウント：
 * 半角相当=1、全角相当=2、改行（textarea内では \n に正規化されるため判別不可）=2
 */
export function getMemoHalfWidthLength(text: string): number {
  let len = 0;
  for (const ch of text) {
    if (ch === '\n' || ch === '\r') {
      len += 2;
    } else {
      const code = ch.codePointAt(0) ?? 0;
      if ((code >= 0x20 && code <= 0x7e) || (code >= 0xff61 && code <= 0xff9f)) {
        len += 1;
      } else {
        len += 2;
      }
    }
  }
  return len;
}

export function validateMemo(rawMemo: string): string | null {
  if (getMemoHalfWidthLength(rawMemo) > APP_CONFIG.memoMaxHalfWidth) {
    return 'メモは全角100文字（半角200文字・改行は半角2文字換算）以内で入力してください。';
  }
  return null;
}

export function validateWritePasscode(rawPasscode: string): {
  valid: boolean;
  message?: string;
} {
  if (!APP_CONFIG.writePasscodeRegex.test(rawPasscode)) {
    return {
      valid: false,
      message:
        '書き込み用パスコードは半角英数字のみ・8文字以上16文字以下で入力してください。',
    };
  }
  return { valid: true };
}

export function validatePlayerName(
  rawName: string,
  allPlayers: Player[],
  editingPlayerId?: string
): string | null {
  const name = (rawName ?? '').trim();
  if (!name) {
    return '対局者名を入力してください。';
  }
  if (getHalfWidthLength(name) > APP_CONFIG.playerNameMaxHalfWidth) {
    return '対局者名は全角8文字（半角16文字）以内で入力してください。';
  }
  const duplicate = allPlayers.find(
    (p) => p.name === name && p.player_id !== editingPlayerId
  );
  if (duplicate) {
    return duplicate.is_active
      ? '同じ名前の対局者がすでに登録されています。'
      : '論理削除済みの対局者と同じ名前は登録・変更できません。';
  }
  return null;
}

export function validatePositiveInteger(
  value: string | number | undefined | null
): number | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

export function validateNegativeInteger(
  value: string | number | undefined | null
): number | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!/^-\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num >= 0) return null;
  return num;
}

export function sanitizeRuleConfig(
  partial: Partial<Record<keyof RuleConfig, string>>,
  fallback: RuleConfig = DEFAULT_RULE_CONFIG
): RuleConfig {
  const game_type =
    partial.game_type === 'hanchan' || partial.game_type === 'tonpuu'
      ? partial.game_type
      : fallback.game_type;

  const pointsKey =
    `${partial.starting_points ?? ''}-${partial.return_points ?? ''}` as PointsPatternKey;
  const matchedPoints = POINTS_PATTERNS.find((p) => p.key === pointsKey);
  const starting_points = matchedPoints
    ? matchedPoints.starting_points
    : fallback.starting_points;
  const return_points = matchedPoints
    ? matchedPoints.return_points
    : fallback.return_points;

  const matchedUma = UMA_PATTERNS.find((u) => u.key === partial.uma_pattern);
  const uma_pattern: UmaPatternKey = matchedUma
    ? matchedUma.key
    : fallback.uma_pattern;

  const parseBoolStr = (
    val: string | undefined,
    fb: 'true' | 'false'
  ): 'true' | 'false' => (val === 'true' || val === 'false' ? val : fb);

  const parsedTobiBusted = validateNegativeInteger(partial.tobi_busted_point);
  const validTobiBustedPoint =
    parsedTobiBusted !== null
      ? String(parsedTobiBusted)
      : fallback.tobi_busted_point;

  const parsedTobiFlyer = validatePositiveInteger(partial.tobi_flyer_point);
  const validTobiFlyerPoint =
    parsedTobiFlyer !== null
      ? String(parsedTobiFlyer)
      : fallback.tobi_flyer_point;

  const parsedChipRate = validatePositiveInteger(partial.chip_rate);
  const validChipRate =
    parsedChipRate !== null ? String(parsedChipRate) : fallback.chip_rate;

  const parsedRate = validatePositiveInteger(partial.settlement_rate);
  const validRate =
    parsedRate !== null ? String(parsedRate) : fallback.settlement_rate;

  return {
    game_type,
    starting_points,
    return_points,
    uma_pattern,
    use_tobi: parseBoolStr(partial.use_tobi, fallback.use_tobi),
    tobi_busted_point: validTobiBustedPoint,
    tobi_flyer_point: validTobiFlyerPoint,
    use_yakitori: parseBoolStr(partial.use_yakitori, fallback.use_yakitori),
    use_chip: parseBoolStr(partial.use_chip, fallback.use_chip),
    chip_rate: validChipRate,
    use_settlement: parseBoolStr(partial.use_settlement, fallback.use_settlement),
    settlement_rate: validRate,
  };
}

/**
 * Sessions 行の12ルール列から UI 用 RuleConfig を復元する。
 * 空・未存在・パターン外の列はデフォルト値へフォールバックする。
 */
export function sessionToRuleConfig(session: SessionRecord | undefined): RuleConfig {
  if (!session) {
    return { ...DEFAULT_RULE_CONFIG };
  }
  const toBoolStr = (val: unknown): string | undefined => {
    if (typeof val === 'boolean') return val ? 'true' : 'false';
    if (typeof val === 'string') {
      const normalized = val.trim().toLowerCase();
      if (normalized === 'true' || normalized === 'false') return normalized;
    }
    return undefined;
  };
  const toStr = (val: unknown): string | undefined =>
    val === undefined || val === null || val === '' ? undefined : String(val);

  return sanitizeRuleConfig(
    {
      game_type: toStr(session.game_type),
      starting_points: toStr(session.starting_points),
      return_points: toStr(session.return_points),
      uma_pattern: toStr(session.uma_pattern),
      use_tobi: toBoolStr(session.use_tobi),
      tobi_busted_point: toStr(session.tobi_busted_point),
      tobi_flyer_point: toStr(session.tobi_flyer_point),
      use_yakitori: toBoolStr(session.use_yakitori),
      use_chip: toBoolStr(session.use_chip),
      chip_rate: toStr(session.chip_rate),
      use_settlement: toBoolStr(session.use_settlement),
      settlement_rate: toStr(session.settlement_rate),
    },
    DEFAULT_RULE_CONFIG
  );
}

/**
 * UI 用 RuleConfig を Sessions テーブル保存用の12型付きプロパティへ変換する。
 */
export function ruleConfigToSessionRuleFields(rules: RuleConfig): Pick<
  SessionRecord,
  | 'game_type'
  | 'starting_points'
  | 'return_points'
  | 'uma_pattern'
  | 'use_tobi'
  | 'tobi_busted_point'
  | 'tobi_flyer_point'
  | 'use_yakitori'
  | 'use_chip'
  | 'chip_rate'
  | 'use_settlement'
  | 'settlement_rate'
> {
  const safe = sanitizeRuleConfig(rules, DEFAULT_RULE_CONFIG);
  return {
    game_type: safe.game_type,
    starting_points: Number(safe.starting_points),
    return_points: Number(safe.return_points),
    uma_pattern: safe.uma_pattern,
    use_tobi: safe.use_tobi === 'true',
    tobi_busted_point: Number(safe.tobi_busted_point),
    tobi_flyer_point: Number(safe.tobi_flyer_point),
    use_yakitori: safe.use_yakitori === 'true',
    use_chip: safe.use_chip === 'true',
    chip_rate: Number(safe.chip_rate),
    use_settlement: safe.use_settlement === 'true',
    settlement_rate: Number(safe.settlement_rate),
  };
}

export function getTobiBustedPoint(rules: RuleConfig): number {
  return validateNegativeInteger(rules.tobi_busted_point) ?? -5;
}

export function getTobiFlyerPoint(rules: RuleConfig): number {
  return validatePositiveInteger(rules.tobi_flyer_point) ?? 5;
}

export function getChipRate(rules: RuleConfig): number {
  return validatePositiveInteger(rules.chip_rate) ?? 2;
}

export function getYakitoriPoints(yakitoriCount: number): {
  penalty: number;
  bonus: number;
} {
  if (yakitoriCount === 1) return { penalty: -15, bonus: 5 };
  if (yakitoriCount === 2) return { penalty: -7, bonus: 7 };
  if (yakitoriCount === 3) return { penalty: -5, bonus: 15 };
  return { penalty: 0, bonus: 0 };
}

export function parseSettingsRowsToRuleConfig(rows: SettingRow[]): RuleConfig {
  const map: Partial<Record<keyof RuleConfig, string>> = {};
  for (const row of rows) {
    if (
      typeof row !== 'object' ||
      row === null ||
      typeof row.setting_key !== 'string'
    ) {
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(DEFAULT_RULE_CONFIG, row.setting_key)) {
      map[row.setting_key as keyof RuleConfig] = String(row.setting_value ?? '').trim();
    }
  }
  return sanitizeRuleConfig(map, DEFAULT_RULE_CONFIG);
}

export function ruleConfigToSettingsRows(
  config: RuleConfig,
  updatedAt = getNowTimestamp()
): SettingRow[] {
  return (Object.keys(DEFAULT_RULE_CONFIG) as (keyof RuleConfig)[]).map((key) => ({
    setting_key: key,
    setting_value: String(config[key]),
    updated_at: updatedAt,
  }));
}

export function getRuleSummaryText(rules: RuleConfig): string {
  const typeLabel = rules.game_type === 'hanchan' ? '半荘' : '東風';
  const startLabel = Number(rules.starting_points).toLocaleString('ja-JP');
  const retLabel = Number(rules.return_points).toLocaleString('ja-JP');
  const umaLabel = rules.uma_pattern === '0-0' ? 'ウマなし' : `ウマ${rules.uma_pattern}`;
  const extras: string[] = [];
  if (rules.use_tobi === 'true') {
    extras.push(
      `飛び(${getTobiBustedPoint(rules)}/${formatPoint(getTobiFlyerPoint(rules))})`
    );
  }
  if (rules.use_yakitori === 'true') extras.push('焼き鳥');
  if (rules.use_chip === 'true') extras.push(`チップ(${getChipRate(rules)}pt)`);
  const extrasText = extras.length > 0 ? extras.join('・') : '特殊なし';
  return `${typeLabel} · ${startLabel}/${retLabel} · ${umaLabel} · ${extrasText}`;
}

export interface GameScoreEntryInput {
  player_id: string;
  wind: Wind;
  raw_score: number;
}

export interface TobiInput {
  enabled: boolean;
  flyer_id: string | null;
  busted_ids: string[];
}

export function calculateGameDetails(params: {
  session_id: string;
  game_number: number;
  entries: GameScoreEntryInput[];
  rules: RuleConfig;
  tobi: TobiInput;
  yakitori_ids: string[];
}): GameDetail[] {
  const { session_id, game_number, entries, rules, tobi, yakitori_ids } = params;
  if (entries.length !== 4) {
    throw new Error('1試合には4人の対局者が必要です。');
  }

  const returnPoints = Number(rules.return_points);
  const umaConfig =
    UMA_PATTERNS.find((u) => u.key === rules.uma_pattern) ?? UMA_PATTERNS[2];
  const umaValues = umaConfig.values;

  // Sort by raw_score desc, tie-break by wind order (東 < 南 < 西 < 北)
  const sorted = [...entries].sort((a, b) => {
    if (b.raw_score !== a.raw_score) {
      return b.raw_score - a.raw_score;
    }
    return WINDS.indexOf(a.wind) - WINDS.indexOf(b.wind);
  });

  // Base + Uma for ranks 2, 3, 4
  const basePointsByPlayer = new Map<string, number>();
  let sum234 = 0;
  for (let i = 1; i < 4; i++) {
    const item = sorted[i];
    const diff = normalizeZero(Math.ceil((item.raw_score - returnPoints) / 1000));
    const pt = normalizeZero(diff + umaValues[i]);
    basePointsByPlayer.set(item.player_id, pt);
    sum234 += pt;
  }
  // Rank 1 gets -(sum of ranks 2, 3, 4) to guarantee zero-sum including Oka & riichi sticks
  basePointsByPlayer.set(sorted[0].player_id, normalizeZero(-sum234));

  // Tobi calculation
  const tobiBustedPoint = getTobiBustedPoint(rules);
  const tobiFlyerPoint = getTobiFlyerPoint(rules);
  const tobiEnabled =
    rules.use_tobi === 'true' &&
    tobi.enabled &&
    Boolean(tobi.flyer_id) &&
    tobi.busted_ids.length > 0;

  // Yakitori calculation
  const yakitoriSet = new Set(
    rules.use_yakitori === 'true' ? yakitori_ids : []
  );
  const yakitoriCount = yakitoriSet.size;
  const { penalty: yakitoriPenalty, bonus: yakitoriBonus } =
    rules.use_yakitori === 'true'
      ? getYakitoriPoints(yakitoriCount)
      : { penalty: 0, bonus: 0 };

  const rankByPlayer = new Map<string, number>();
  sorted.forEach((item, idx) => {
    rankByPlayer.set(item.player_id, idx + 1);
  });

  return [...entries]
    .sort((a, b) => WINDS.indexOf(a.wind) - WINDS.indexOf(b.wind))
    .map((entry) => {
      const rank = rankByPlayer.get(entry.player_id) ?? 4;
      const base = basePointsByPlayer.get(entry.player_id) ?? 0;

      let is_tobi = false;
      let tobi_count = 0;
      let tobiPoint = 0;
      if (tobiEnabled) {
        if (tobi.busted_ids.includes(entry.player_id)) {
          is_tobi = true;
          tobiPoint = tobiBustedPoint;
        } else if (tobi.flyer_id === entry.player_id) {
          tobi_count = tobi.busted_ids.length;
          tobiPoint = tobiFlyerPoint * tobi_count;
        }
      }

      const is_yakitori =
        rules.use_yakitori === 'true' && yakitoriSet.has(entry.player_id);
      const yakitoriPoint =
        rules.use_yakitori === 'true' && yakitoriCount >= 1 && yakitoriCount <= 3
          ? is_yakitori
            ? yakitoriPenalty
            : yakitoriBonus
          : 0;

      const final_point = normalizeZero(base + tobiPoint + yakitoriPoint);

      return {
        session_id,
        game_number,
        player_id: entry.player_id,
        wind: entry.wind,
        raw_score: entry.raw_score,
        rank,
        is_tobi,
        tobi_count,
        is_yakitori,
        final_point,
      };
    });
}

/**
 * saveSession 用の完全正規化ペイロードを生成する。
 */
export function buildSessionSavePayload(draft: SessionDraft): {
  session_id: string;
  session: Omit<SessionRecord, 'revision' | 'created_at' | 'updated_at'>;
  daily_records: DailyRecord[];
  game_details: GameDetail[];
} {
  const useChip = draft.rules.use_chip === 'true';
  const useTobi = draft.rules.use_tobi === 'true';
  const useYakitori = draft.rules.use_yakitori === 'true';

  const gameDetails: GameDetail[] = [];
  const gameCountMap = new Map<string, number>();
  const gameSumMap = new Map<string, number>();

  draft.games.forEach((g, idx) => {
    const gameNum = idx + 1;
    g.details.forEach((d) => {
      gameDetails.push({
        session_id: draft.session_id,
        game_number: gameNum,
        player_id: d.player_id,
        wind: d.wind,
        raw_score: d.raw_score,
        rank: d.rank,
        is_tobi: useTobi ? d.is_tobi : false,
        tobi_count: useTobi ? d.tobi_count : 0,
        is_yakitori: useYakitori ? d.is_yakitori : false,
        final_point: d.final_point,
      });
      gameCountMap.set(d.player_id, (gameCountMap.get(d.player_id) ?? 0) + 1);
      gameSumMap.set(
        d.player_id,
        (gameSumMap.get(d.player_id) ?? 0) + d.final_point
      );
    });
  });

  const dailyRecords: DailyRecord[] = [];
  const chipRate = getChipRate(draft.rules);
  for (const pid of draft.participant_ids) {
    const game_count = gameCountMap.get(pid) ?? 0;
    const chip_diff = useChip ? normalizeZero(draft.chips[pid] ?? 0) : 0;
    if (game_count === 0 && chip_diff === 0) {
      continue;
    }
    const chip_point = useChip ? normalizeZero(chip_diff * chipRate) : 0;
    const gameSum = gameSumMap.get(pid) ?? 0;
    const total_point = normalizeZero(gameSum + chip_point);

    dailyRecords.push({
      session_id: draft.session_id,
      player_id: pid,
      game_count,
      chip_diff,
      chip_point,
      total_point,
    });
  }

  return {
    session_id: draft.session_id,
    session: {
      session_id: draft.session_id,
      date: draft.date,
      memo: draft.memo ?? '',
      ...ruleConfigToSessionRuleFields(draft.rules),
    },
    daily_records: dailyRecords,
    game_details: gameDetails,
  };
}
