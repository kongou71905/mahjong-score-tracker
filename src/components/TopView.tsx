import React from 'react';
import {
  ChevronRight,
  ClipboardEdit,
  Eye,
  History,
  Settings2,
  Sliders,
  Users,
} from 'lucide-react';
import { AppView, AuthMode, RuleConfig, StorageMode } from '../types/mahjong';
import { getRuleSummaryText } from '../utils/mahjongCalc';

interface TopViewProps {
  rules: RuleConfig;
  activePlayerCount: number;
  sessionCount: number;
  storageMode: StorageMode;
  authMode: AuthMode;
  hasResumeDraft: boolean;
  onNavigate: (view: AppView) => void;
}

export const TopView: React.FC<TopViewProps> = ({
  rules,
  activePlayerCount,
  sessionCount,
  storageMode,
  authMode,
  hasResumeDraft,
  onNavigate,
}) => {
  const isReadOnly = storageMode === 'gas' && authMode === 'readonly';

  const menuItems: {
    view: AppView;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    disabled?: boolean;
  }[] = [
    {
      view: 'history',
      title: '過去データ',
      subtitle: `保存済み ${sessionCount} 対局の成績確認${isReadOnly ? '' : '・編集・削除'}`,
      icon: <History size={20} />,
    },
    {
      view: 'players',
      title: '対局者管理',
      subtitle: isReadOnly
        ? '閲覧専用モードでは操作できません'
        : `登録中 ${activePlayerCount} 名の追加・名前変更・削除`,
      icon: <Users size={20} />,
      disabled: isReadOnly,
    },
    {
      view: 'rules',
      title: 'ルール設定',
      subtitle: isReadOnly
        ? `閲覧のみ · ${getRuleSummaryText(rules)}`
        : getRuleSummaryText(rules),
      icon: <Sliders size={20} />,
    },
    {
      view: 'connection',
      title: '接続設定',
      subtitle:
        storageMode === 'gas'
          ? isReadOnly
            ? 'GAS連携（閲覧専用） · パスコード入力・共有リンク'
            : 'GAS連携（書き込み可） · 共有リンク発行・接続テスト'
          : '体験モード（保存されません） · GAS URL登録・接続',
      icon: <Settings2 size={20} />,
    },
  ];

  const appVersion =
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '4.0.0';

  return (
    <div className="flex-1 flex flex-col gap-5">
      {/* Read-only Mode Banner */}
      {isReadOnly && (
        <div
          className="rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--color-warning-soft)',
            borderColor: '#fde68a',
            color: 'var(--color-warning)',
          }}
        >
          <div className="flex items-center gap-2 text-sm font-bold">
            <Eye size={18} />
            <span>閲覧専用モード</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary text-xs px-3 min-h-[38px]"
            onClick={() => onNavigate('connection')}
          >
            接続設定で認証する
          </button>
        </div>
      )}

      {/* Primary Action Card */}
      <section className="surface-card p-6">
        <p
          className="text-xs font-medium"
          style={{ color: 'var(--color-text-muted)' }}
        >
          現在の適用ルール · {getRuleSummaryText(rules)}
        </p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight">
          対局をはじめる
        </h2>
        <p
          className="mt-1.5 text-sm"
          style={{ color: 'var(--color-text-secondary)' }}
        >
          {isReadOnly
            ? '閲覧専用モードのため、新規の成績入力はできません。書き込みを行うには接続設定でパスコードを入力してください。'
            : hasResumeDraft
              ? '未確定の対局データ（下書き）があります。「成績入力」を押すと再開または破棄を選択できます。'
              : '対局日と参加対局者（4名以上）を選んでスコア入力を開始します。'}
        </p>
        <div className="mt-5">
          <button
            type="button"
            className="btn btn-primary w-full sm:w-auto min-w-[220px] h-12 text-base"
            disabled={isReadOnly}
            onClick={() => onNavigate('setup')}
          >
            <ClipboardEdit size={18} />
            <span>成績入力</span>
          </button>
        </div>
      </section>

      {/* Secondary Navigation List */}
      <nav className="surface-card overflow-hidden" aria-label="メインメニュー">
        {menuItems.map((item, idx) => (
          <button
            key={item.view}
            type="button"
            disabled={item.disabled}
            onClick={() => onNavigate(item.view)}
            className={`w-full px-5 py-4 flex items-center justify-between gap-4 text-left transition-colors ${
              item.disabled
                ? 'opacity-45 cursor-not-allowed'
                : 'hover:bg-[#faf9f5] cursor-pointer'
            }`}
            style={{
              minHeight: '64px',
              borderTop: idx === 0 ? 'none' : '1px solid var(--color-border)',
              backgroundColor: 'transparent',
            }}
          >
            <div className="flex items-center gap-4 min-w-0">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'var(--color-surface-subtle)',
                  color: 'var(--color-text)',
                }}
              >
                {item.icon}
              </div>
              <div className="min-w-0">
                <div className="text-base font-bold">{item.title}</div>
                <div
                  className="text-xs mt-0.5 truncate"
                  style={{ color: 'var(--color-text-secondary)' }}
                >
                  {item.subtitle}
                </div>
              </div>
            </div>
            <ChevronRight
              size={18}
              className="shrink-0"
              style={{ color: 'var(--color-text-muted)' }}
            />
          </button>
        ))}
      </nav>

      {/* App Version Footer */}
      <footer
        className="mt-auto pt-2 pb-1 text-center text-xs font-medium tabular-nums"
        style={{ color: 'var(--color-text-muted)' }}
      >
        ver.{appVersion}
      </footer>
    </div>
  );
};
