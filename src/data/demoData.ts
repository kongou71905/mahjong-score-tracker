import {
  DEFAULT_RULE_CONFIG,
  DailyRecord,
  GameDetail,
  InitialDataPayload,
  Player,
  SessionRecord,
} from '../types/mahjong';
import { ruleConfigToSettingsRows } from '../utils/mahjongCalc';

/**
 * 体験モード用の初期サンプルデータ（メモリ限定・ゼロサム検証済み）。
 * localStorage やスプレッドシートへは一切保存されない。
 */
export function createDemoInitialData(): InitialDataPayload {
  const players: Player[] = [
    {
      player_id: 'P001',
      name: '佐藤',
      is_active: true,
      created_at: '2025/12/01 19:00:00',
    },
    {
      player_id: 'P002',
      name: '鈴木',
      is_active: true,
      created_at: '2025/12/01 19:00:00',
    },
    {
      player_id: 'P003',
      name: '高橋',
      is_active: true,
      created_at: '2025/12/01 19:00:00',
    },
    {
      player_id: 'P004',
      name: '田中',
      is_active: true,
      created_at: '2025/12/01 19:00:00',
    },
    {
      player_id: 'P005',
      name: '伊藤',
      is_active: true,
      created_at: '2026/02/10 20:00:00',
    },
    {
      player_id: 'P006',
      name: '渡辺',
      is_active: false,
      created_at: '2025/12/01 19:00:00',
    },
  ];

  const sessions: SessionRecord[] = [
    {
      session_id: 'demo-session-2025-12-20',
      date: '2025/12/20',
      revision: 1,
      memo: '年末テスト対局（旧メンバー参加）',
      created_at: '2025/12/20 22:30:00',
      updated_at: '2025/12/20 22:30:00',
      game_type: 'hanchan',
      starting_points: 25000,
      return_points: 30000,
      uma_pattern: '10-20',
      use_tobi: false,
      tobi_busted_point: -5,
      tobi_flyer_point: 5,
      use_yakitori: false,
      use_chip: true,
      chip_rate: 2,
      use_settlement: true,
      settlement_rate: 50,
    },
    {
      session_id: 'demo-session-2026-11-16',
      date: '2026/11/16',
      revision: 1,
      memo: '2戦目で佐藤が四暗刻\nチップ精算済み',
      created_at: '2026/11/16 23:10:00',
      updated_at: '2026/11/16 23:10:00',
      game_type: 'hanchan',
      starting_points: 25000,
      return_points: 30000,
      uma_pattern: '10-20',
      use_tobi: true,
      tobi_busted_point: -5,
      tobi_flyer_point: 5,
      use_yakitori: true,
      use_chip: true,
      chip_rate: 2,
      use_settlement: true,
      settlement_rate: 50,
    },
    {
      session_id: 'demo-session-2026-11-23-a',
      date: '2026/11/23',
      revision: 2,
      memo: '',
      created_at: '2026/11/23 20:45:00',
      updated_at: '2026/11/23 21:05:00',
      game_type: 'tonpuu',
      starting_points: 25000,
      return_points: 30000,
      uma_pattern: '5-15',
      use_tobi: true,
      tobi_busted_point: -5,
      tobi_flyer_point: 5,
      use_yakitori: false,
      use_chip: false,
      chip_rate: 2,
      use_settlement: true,
      settlement_rate: 50,
    },
  ];

  const game_details: GameDetail[] = [
    // Session 1 (2025/12/20): 25k/30k, 10-20, no tobi, no yakitori
    // 35200 (+44), 32400 (+13), 20000 (-20), 12400 (-37) => sum 0
    {
      session_id: 'demo-session-2025-12-20',
      game_number: 1,
      player_id: 'P001',
      wind: '東',
      raw_score: 35200,
      rank: 1,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: 44,
    },
    {
      session_id: 'demo-session-2025-12-20',
      game_number: 1,
      player_id: 'P002',
      wind: '南',
      raw_score: 32400,
      rank: 2,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: 13,
    },
    {
      session_id: 'demo-session-2025-12-20',
      game_number: 1,
      player_id: 'P003',
      wind: '西',
      raw_score: 20000,
      rank: 3,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: -20,
    },
    {
      session_id: 'demo-session-2025-12-20',
      game_number: 1,
      player_id: 'P006',
      wind: '北',
      raw_score: 12400,
      rank: 4,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: -37,
    },

    // Session 2 (2026/11/16): 2 games, 25k/30k, 10-20, tobi -5/+5, yakitori ON
    // Game 1: P001 35200(+44), P002 32400(+13), P003 20000(-20), P004 12400(-37) => sum 0
    {
      session_id: 'demo-session-2026-11-16',
      game_number: 1,
      player_id: 'P001',
      wind: '東',
      raw_score: 35200,
      rank: 1,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: 44,
    },
    {
      session_id: 'demo-session-2026-11-16',
      game_number: 1,
      player_id: 'P002',
      wind: '南',
      raw_score: 32400,
      rank: 2,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: 13,
    },
    {
      session_id: 'demo-session-2026-11-16',
      game_number: 1,
      player_id: 'P003',
      wind: '西',
      raw_score: 20000,
      rank: 3,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: -20,
    },
    {
      session_id: 'demo-session-2026-11-16',
      game_number: 1,
      player_id: 'P004',
      wind: '北',
      raw_score: 12400,
      rank: 4,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: -37,
    },
    // Game 2 (P005 substitutes for P004):
    // P001: 48000 (1st) -> base = -(10 + (-20) + (-54)) = +64, flyer(1)=+5, yakitori non-target=+5 => +74
    // P002: 30000 (2nd) -> 0+10=+10, yakitori non-target=+5 => +15
    // P003: 26000 (3rd) -> -4-10=-14, yakitori non-target=+5 => -9 (wait: recalc base1: -(10 - 14 - 54) = +58!)
    // Check:
    //   P002 (2nd): (30000-30000)/1000 = 0 + 10 = +10; +5(yakitori) = +15
    //   P003 (3rd): (26000-30000)/1000 = -4 - 10 = -14; +5(yakitori) = -9
    //   P005 (4th): (-4000-30000)/1000 = -34 - 20 = -54; -5(busted) -15(yakitori) = -74
    //   P001 (1st): -(10 - 14 - 54) = +58; +5(flyer) +5(yakitori) = +68
    //   Sum raw: 48000 + 30000 + 26000 - 4000 = 100000
    //   Sum final: 68 + 15 - 9 - 74 = 0! Exact!
    {
      session_id: 'demo-session-2026-11-16',
      game_number: 2,
      player_id: 'P001',
      wind: '南',
      raw_score: 48000,
      rank: 1,
      is_tobi: false,
      tobi_count: 1,
      is_yakitori: false,
      final_point: 68,
    },
    {
      session_id: 'demo-session-2026-11-16',
      game_number: 2,
      player_id: 'P002',
      wind: '西',
      raw_score: 30000,
      rank: 2,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: 15,
    },
    {
      session_id: 'demo-session-2026-11-16',
      game_number: 2,
      player_id: 'P003',
      wind: '北',
      raw_score: 26000,
      rank: 3,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: -9,
    },
    {
      session_id: 'demo-session-2026-11-16',
      game_number: 2,
      player_id: 'P005',
      wind: '東',
      raw_score: -4000,
      rank: 4,
      is_tobi: true,
      tobi_count: 0,
      is_yakitori: true,
      final_point: -74,
    },

    // Session 3 (2026/11/23): 1 game tonpuu, 25k/30k, 5-15, tobi -5/+5, no yakitori, no chip
    // P004 38000(1st), P003 28000(2nd), P002 22000(3rd), P001 12000(4th) => sum 100000
    // 2nd: -2 + 5 = +3
    // 3rd: -8 - 5 = -13
    // 4th: -18 - 15 = -33
    // 1st: -(3 - 13 - 33) = +43
    // Sum: 43 + 3 - 13 - 33 = 0!
    {
      session_id: 'demo-session-2026-11-23-a',
      game_number: 1,
      player_id: 'P001',
      wind: '北',
      raw_score: 12000,
      rank: 4,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: -33,
    },
    {
      session_id: 'demo-session-2026-11-23-a',
      game_number: 1,
      player_id: 'P002',
      wind: '西',
      raw_score: 22000,
      rank: 3,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: -13,
    },
    {
      session_id: 'demo-session-2026-11-23-a',
      game_number: 1,
      player_id: 'P003',
      wind: '南',
      raw_score: 28000,
      rank: 2,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: 3,
    },
    {
      session_id: 'demo-session-2026-11-23-a',
      game_number: 1,
      player_id: 'P004',
      wind: '東',
      raw_score: 38000,
      rank: 1,
      is_tobi: false,
      tobi_count: 0,
      is_yakitori: false,
      final_point: 43,
    },
  ];

  const daily_records: DailyRecord[] = [
    // Session 1: chips +2, -1, -1, 0 (rate 2 => +4, -2, -2, 0)
    { session_id: 'demo-session-2025-12-20', player_id: 'P001', game_count: 1, chip_diff: 2, chip_point: 4, total_point: 48 },
    { session_id: 'demo-session-2025-12-20', player_id: 'P002', game_count: 1, chip_diff: -1, chip_point: -2, total_point: 11 },
    { session_id: 'demo-session-2025-12-20', player_id: 'P003', game_count: 1, chip_diff: -1, chip_point: -2, total_point: -22 },
    { session_id: 'demo-session-2025-12-20', player_id: 'P006', game_count: 1, chip_diff: 0, chip_point: 0, total_point: -37 },

    // Session 2: game sums P001=112, P002=28, P003=-29, P004=-37, P005=-74
    // chips: P001=+3(+6), P002=0(0), P003=-1(-2), P004=-1(-2), P005=-1(-2) => sum 0
    { session_id: 'demo-session-2026-11-16', player_id: 'P001', game_count: 2, chip_diff: 3, chip_point: 6, total_point: 118 },
    { session_id: 'demo-session-2026-11-16', player_id: 'P002', game_count: 2, chip_diff: 0, chip_point: 0, total_point: 28 },
    { session_id: 'demo-session-2026-11-16', player_id: 'P003', game_count: 2, chip_diff: -1, chip_point: -2, total_point: -31 },
    { session_id: 'demo-session-2026-11-16', player_id: 'P004', game_count: 1, chip_diff: -1, chip_point: -2, total_point: -39 },
    { session_id: 'demo-session-2026-11-16', player_id: 'P005', game_count: 1, chip_diff: -1, chip_point: -2, total_point: -76 },

    // Session 3: no chips
    { session_id: 'demo-session-2026-11-23-a', player_id: 'P001', game_count: 1, chip_diff: 0, chip_point: 0, total_point: -33 },
    { session_id: 'demo-session-2026-11-23-a', player_id: 'P002', game_count: 1, chip_diff: 0, chip_point: 0, total_point: -13 },
    { session_id: 'demo-session-2026-11-23-a', player_id: 'P003', game_count: 1, chip_diff: 0, chip_point: 0, total_point: 3 },
    { session_id: 'demo-session-2026-11-23-a', player_id: 'P004', game_count: 1, chip_diff: 0, chip_point: 0, total_point: 43 },
  ];

  return {
    players,
    sessions,
    daily_records,
    game_details,
    settings: ruleConfigToSettingsRows(DEFAULT_RULE_CONFIG, '2026/11/16 20:00:00'),
    writePasscodeConfigured: true,
  };
}
