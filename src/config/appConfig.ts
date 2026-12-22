/**
 * アプリ全体で共有するビルド時組み込み共通設定。
 * タイムアウト値やバリデーション定数を各画面・通信処理に直書きせずここで一元管理する。
 */
export const APP_CONFIG = {
  /** クライアント要求GAS APIバージョン（package.json の version を単一管理元とする） */
  requiredApiVersion:
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '4.0.1',

  /** 参照系APIタイムアウト（ミリ秒）：15秒 */
  apiTimeoutReadMs: 15_000,

  /** 書き込み系APIタイムアウト（ミリ秒）：20秒 */
  apiTimeoutWriteMs: 20_000,

  /** 書き込み用パスコード形式：半角英数字のみ・8〜16文字 */
  writePasscodeRegex: /^[A-Za-z0-9]{8,16}$/,

  /** 対局者名の最大文字数（半角=1 / 全角=2 換算：全角8文字／半角16文字） */
  playerNameMaxHalfWidth: 16,

  /** セッションメモの最大文字数（半角=1 / 全角=2 / 改行=2 換算：全角100文字／半角200文字） */
  memoMaxHalfWidth: 200,

  /** 複数タブロック生存ハートビート間隔（ミリ秒） */
  tabLockHeartbeatMs: 2_000,

  /** 複数タブロック失効判定時間（ミリ秒） */
  tabLockStaleMs: 6_000,
} as const;
