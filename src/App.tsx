import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Settings2, X } from 'lucide-react';
import { ConnectionView } from './components/ConnectionView';
import { HistoryView } from './components/HistoryView';
import { PlayersView } from './components/PlayersView';
import { RuleSettingsView } from './components/RuleSettingsView';
import { ScoreboardView } from './components/ScoreboardView';
import { SessionSetupView } from './components/SessionSetupView';
import { TopView } from './components/TopView';
import {
  applyQueryGasUrlOnStartup,
  clearEditSessionDraft,
  clearGasUrlFromAddressBar,
  clearNewSessionDraft,
  deleteSessionApi,
  doesSessionMatchSavedData,
  fetchInitialData,
  getNewSessionDraft,
  getSavedGasUrl,
  getStorageMode,
  saveNewSessionDraft,
  savePlayersApi,
  saveSessionApi,
  saveSettingsApi,
  setSavedGasUrl,
  setStorageMode,
  syncGasUrlToAddressBar,
  updateSessionApi,
} from './services/api';
import {
  AppView,
  DEFAULT_RULE_CONFIG,
  DailyRecord,
  GameDetail,
  InitialDataPayload,
  Player,
  RuleConfig,
  SessionDraft,
  StorageMode,
} from './types/mahjong';
import {
  buildSessionSavePayload,
  parseSettingsRowsToRuleConfig,
  ruleConfigToSettingsRows,
} from './utils/mahjongCalc';

export default function App() {
  const [view, setView] = useState<AppView>('top');
  const [storageMode, setModeState] = useState<StorageMode | null>(null);
  const [gasUrl, setGasUrlState] = useState<string>('');

  const [players, setPlayers] = useState<Player[]>([]);
  const [dailyRecords, setDailyRecords] = useState<DailyRecord[]>([]);
  const [gameDetails, setGameDetails] = useState<GameDetail[]>([]);
  const [rules, setRules] = useState<RuleConfig>(DEFAULT_RULE_CONFIG);
  const [activeDraft, setActiveDraft] = useState<SessionDraft | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [queryNotice, setQueryNotice] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);

  const applyFetchedData = useCallback(
    (
      data: InitialDataPayload,
      mode: StorageMode,
      url: string,
      restoreDraftOnLoad: boolean
    ) => {
      setPlayers(data.players);
      setDailyRecords(data.daily_records);
      setGameDetails(data.game_details);
      setRules(parseSettingsRowsToRuleConfig(data.settings));
      setSyncNotice(null);

      if (restoreDraftOnLoad) {
        clearEditSessionDraft();
        const restored = getNewSessionDraft({ mode, gasUrl: url });
        if (restored.error) {
          setDraftNotice(restored.error);
        }
        if (restored.draft) {
          setActiveDraft(restored.draft);
          setView('scoreboard');
          return;
        }
      }
      setActiveDraft(null);
      setView('top');
    },
    []
  );

  const loadData = useCallback(
    async (mode: StorageMode, url: string, restoreDraftOnLoad: boolean) => {
      setLoading(true);
      setBootError(null);
      try {
        const data = await fetchInitialData(mode, url);
        applyFetchedData(data, mode, url, restoreDraftOnLoad);
      } catch (err) {
        setBootError(
          err instanceof Error
            ? err.message
            : '初期データの読み込みに失敗しました。'
        );
      } finally {
        setLoading(false);
      }
    },
    [applyFetchedData]
  );

  const runStartup = useCallback(() => {
    setLoading(true);
    setBootError(null);
    try {
      const queryResult = applyQueryGasUrlOnStartup();
      if (queryResult.error) {
        setQueryNotice(queryResult.error);
      }
      const mode = getStorageMode();
      const savedUrl = getSavedGasUrl();
      setModeState(mode);
      setGasUrlState(savedUrl);

      if (!mode || (mode === 'gas' && !savedUrl)) {
        setLoading(false);
        setView('connection');
        return;
      }

      void loadData(mode, savedUrl, true);
    } catch (err) {
      setBootError(
        err instanceof Error
          ? err.message
          : 'ブラウザの保存領域（localStorage）へのアクセスに失敗しました。プライベートブラウズ設定や権限を確認してください。'
      );
      setLoading(false);
    }
  }, [loadData]);

  useEffect(() => {
    runStartup();
  }, [runStartup]);

  const handleSaveGasConnection = async (nextUrl: string) => {
    const trimmedUrl = nextUrl.trim();
    const data = await fetchInitialData('gas', trimmedUrl);

    if (storageMode === 'gas' && gasUrl !== trimmedUrl) {
      clearEditSessionDraft();
    }
    setSavedGasUrl(trimmedUrl);
    setGasUrlState(trimmedUrl);
    setModeState('gas');
    setQueryNotice(null);
    setDraftNotice(null);
    syncGasUrlToAddressBar(trimmedUrl);
    applyFetchedData(data, 'gas', trimmedUrl, true);
  };

  const handleUseLocalMode = async () => {
    const data = await fetchInitialData('local', '');
    setStorageMode('local');
    setModeState('local');
    setQueryNotice(null);
    setDraftNotice(null);
    clearGasUrlFromAddressBar();
    applyFetchedData(data, 'local', '', true);
  };

  const handleSaveRules = async (nextRules: RuleConfig) => {
    if (!storageMode) return;
    const rows = ruleConfigToSettingsRows(nextRules);
    const savedRows = await saveSettingsApi(storageMode, gasUrl, rows);
    setRules(parseSettingsRowsToRuleConfig(savedRows));
    setView('top');
  };

  const handleSavePlayers = async (
    payload: { player_id: string; name: string; is_active: boolean }[]
  ) => {
    if (!storageMode) return;
    const updated = await savePlayersApi(storageMode, gasUrl, payload);
    setPlayers(updated);
  };

  const handleStartSession = (draft: SessionDraft) => {
    if (!storageMode) {
      setActiveDraft(draft);
      setView('scoreboard');
      return;
    }
    const result = saveNewSessionDraft(draft, { mode: storageMode, gasUrl });
    setDraftNotice(result.error ?? result.conflictWarning ?? null);
    setActiveDraft(result.draft);
    setView('scoreboard');
  };

  const handleUpdateDraft = (nextDraft: SessionDraft) => {
    if (nextDraft.mode === 'new' && storageMode) {
      const result = saveNewSessionDraft(nextDraft, {
        mode: storageMode,
        gasUrl,
      });
      setDraftNotice(result.error ?? result.conflictWarning ?? null);
      setActiveDraft(result.draft);
    } else {
      setActiveDraft(nextDraft);
    }
  };

  const applyLocalSessionWrite = useCallback(
    (payload: {
      session_id: string;
      daily_records: DailyRecord[];
      game_details: GameDetail[];
    }) => {
      const filteredDaily = payload.daily_records.filter(
        (r) => !(r.game_count === 0 && r.chip_diff === 0)
      );
      setDailyRecords((prev) => [
        ...prev.filter((r) => r.session_id !== payload.session_id),
        ...filteredDaily,
      ]);
      setGameDetails((prev) => [
        ...prev.filter((g) => g.session_id !== payload.session_id),
        ...payload.game_details,
      ]);
    },
    []
  );

  const handleFinalizeSession = async (
    draft: SessionDraft,
    options?: { forceOverwrite?: boolean }
  ): Promise<{ conflict?: boolean; message?: string } | void> => {
    if (!storageMode) return;
    const payload = buildSessionSavePayload(draft, players);
    let prefetchedData: InitialDataPayload | null = null;

    if (draft.mode === 'edit' || options?.forceOverwrite) {
      await updateSessionApi(storageMode, gasUrl, payload);
      if (draft.mode === 'edit') {
        clearEditSessionDraft();
      } else {
        clearNewSessionDraft({
          sessionId: draft.session_id,
          revision: draft.revision,
          target: { mode: storageMode, gasUrl },
        });
      }
    } else {
      const res = await saveSessionApi(storageMode, gasUrl, payload);
      if (res.skipped) {
        const latest = await fetchInitialData(storageMode, gasUrl);
        if (!doesSessionMatchSavedData(latest, payload)) {
          return {
            conflict: true,
            message:
              '同じ対局IDのデータがすでに保存されており、今回の内容と一致しません。\n別タブでの保存、または前回の不完全な保存が残っている可能性があります。\n\n下書きは保持されています。今回の入力内容で上書き更新しますか？',
          };
        }
        prefetchedData = latest;
      }
      clearNewSessionDraft({
        sessionId: draft.session_id,
        revision: draft.revision,
        target: { mode: storageMode, gasUrl },
      });
    }

    setDraftNotice(null);
    applyLocalSessionWrite(payload);
    setActiveDraft(null);
    setView(draft.mode === 'edit' ? 'history' : 'top');

    try {
      const refreshed =
        prefetchedData ?? (await fetchInitialData(storageMode, gasUrl));
      setPlayers(refreshed.players);
      setDailyRecords(refreshed.daily_records);
      setGameDetails(refreshed.game_details);
      setRules(parseSettingsRowsToRuleConfig(refreshed.settings));
      setSyncNotice(null);
    } catch {
      setSyncNotice(
        '対局データの保存は完了しましたが、最新一覧の再取得に失敗しました。通信状況を確認して「再同期」を押してください。'
      );
    }
  };

  const handleDiscardDraft = () => {
    setDraftNotice(null);
    if (activeDraft?.mode === 'edit') {
      clearEditSessionDraft();
      setActiveDraft(null);
      setView('history');
    } else {
      if (activeDraft && storageMode) {
        clearNewSessionDraft({
          sessionId: activeDraft.session_id,
          revision: activeDraft.revision,
          target: { mode: storageMode, gasUrl },
        });
      }
      setActiveDraft(null);
      setView('top');
    }
  };

  const handleViewHistorySession = (viewDraft: SessionDraft) => {
    setActiveDraft(viewDraft);
    setView('scoreboard');
  };

  const handleEnterEditMode = () => {
    if (!activeDraft || activeDraft.mode !== 'view') return;
    const editDraft: SessionDraft = {
      ...activeDraft,
      mode: 'edit',
    };
    setActiveDraft(editDraft);
  };

  const handleBackFromView = () => {
    setActiveDraft(null);
    setView('history');
  };

  const handleDeleteHistorySession = async (sessionId: string) => {
    if (!storageMode) return;
    await deleteSessionApi(storageMode, gasUrl, sessionId);
    clearEditSessionDraft();

    setDailyRecords((prev) => prev.filter((r) => r.session_id !== sessionId));
    setGameDetails((prev) => prev.filter((g) => g.session_id !== sessionId));
    setActiveDraft(null);
    setView('history');

    try {
      const refreshed = await fetchInitialData(storageMode, gasUrl);
      setPlayers(refreshed.players);
      setDailyRecords(refreshed.daily_records);
      setGameDetails(refreshed.game_details);
      setRules(parseSettingsRowsToRuleConfig(refreshed.settings));
      setSyncNotice(null);
    } catch {
      setSyncNotice(
        '対局データの削除は完了しましたが、最新一覧の再取得に失敗しました。通信状況を確認して「再同期」を押してください。'
      );
    }
  };

  const handleRetrySync = async () => {
    if (!storageMode || syncing) return;
    setSyncing(true);
    try {
      const refreshed = await fetchInitialData(storageMode, gasUrl);
      setPlayers(refreshed.players);
      setDailyRecords(refreshed.daily_records);
      setGameDetails(refreshed.game_details);
      setRules(parseSettingsRowsToRuleConfig(refreshed.settings));
      setSyncNotice(null);
    } catch (err) {
      setSyncNotice(
        err instanceof Error
          ? `最新一覧の再取得に失敗しました: ${err.message}`
          : '最新一覧の再取得に失敗しました。通信状況を確認して再度「再同期」を押してください。'
      );
    } finally {
      setSyncing(false);
    }
  };

  const activePlayerCount = useMemo(
    () => players.filter((p) => p.is_active).length,
    [players]
  );

  const sessionCount = useMemo(
    () => new Set(dailyRecords.map((r) => r.session_id)).size,
    [dailyRecords]
  );

  const isLockedTableLayout = view === 'scoreboard' || view === 'history';

  return (
    <div className="app-shell">
      {/* Sticky App Header */}
      <header className="app-header">
        <div className="app-header-inner">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-base sm:text-lg font-bold tracking-tight truncate">
              麻雀成績管理
            </h1>
            {storageMode && (
              <span
                className="text-xs font-medium whitespace-nowrap"
                style={{ color: 'var(--color-text-muted)' }}
              >
                {storageMode === 'gas' ? 'GAS連携' : 'ブラウザ保存'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {storageMode && view === 'top' && (
              <button
                type="button"
                className="btn btn-ghost px-3 text-xs"
                onClick={() => void loadData(storageMode, gasUrl, false)}
                disabled={loading}
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                <span>再読込</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className={isLockedTableLayout ? 'app-main-locked' : 'app-main'}>
        {queryNotice && view === 'connection' && (
          <div
            className="mb-4 rounded-xl border p-3.5 text-sm font-medium"
            style={{
              backgroundColor: 'var(--color-danger-soft)',
              borderColor: '#fecaca',
              color: 'var(--color-danger)',
            }}
          >
            URLパラメータのGAS URLが不正なため反映できませんでした: {queryNotice}
          </div>
        )}

        {draftNotice && (
          <div
            className="mb-3 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 shrink-0"
            style={{
              backgroundColor: 'var(--color-warning-soft)',
              borderColor: '#fde68a',
              color: 'var(--color-warning)',
            }}
            role="status"
          >
            <span>{draftNotice}</span>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="通知を閉じる"
              onClick={() => setDraftNotice(null)}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {syncNotice && (
          <div
            className="mb-3 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2.5 shrink-0"
            style={{
              backgroundColor: 'var(--color-warning-soft)',
              borderColor: '#fde68a',
              color: 'var(--color-warning)',
            }}
            role="status"
          >
            <span className="flex-1 min-w-[200px]">{syncNotice}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                className="btn btn-secondary text-xs px-3"
                disabled={syncing}
                onClick={() => void handleRetrySync()}
              >
                <RefreshCw
                  size={14}
                  className={syncing ? 'animate-spin' : ''}
                />
                <span>{syncing ? '同期中...' : '再同期'}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="通知を閉じる"
                onClick={() => setSyncNotice(null)}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="surface-card p-10 text-center flex flex-col items-center justify-center gap-3 my-auto">
            <RefreshCw
              size={24}
              className="animate-spin"
              style={{ color: 'var(--color-accent)' }}
            />
            <p
              className="text-sm font-semibold"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              データを読み込んでいます...
            </p>
          </div>
        ) : bootError ? (
          <div className="surface-card p-6 max-w-lg mx-auto my-8">
            <h2
              className="text-lg font-bold"
              style={{ color: 'var(--color-danger)' }}
            >
              データの読み込みに失敗しました
            </h2>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              {bootError}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  storageMode
                    ? void loadData(storageMode, gasUrl, true)
                    : runStartup()
                }
              >
                <RefreshCw size={16} />
                <span>再試行</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setBootError(null);
                  setView('connection');
                }}
              >
                <Settings2 size={16} />
                <span>接続設定を開く</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {view === 'connection' && (
              <ConnectionView
                initialGasUrl={gasUrl}
                currentMode={storageMode}
                hasBack={Boolean(storageMode)}
                onBack={() => setView('top')}
                onSaveGas={handleSaveGasConnection}
                onUseLocalMode={handleUseLocalMode}
              />
            )}

            {view === 'top' && storageMode && (
              <TopView
                rules={rules}
                activePlayerCount={activePlayerCount}
                sessionCount={sessionCount}
                storageMode={storageMode}
                onNavigate={(nextView) => setView(nextView)}
              />
            )}

            {view === 'rules' && (
              <RuleSettingsView
                initialRules={rules}
                onSave={handleSaveRules}
                onCancel={() => setView('top')}
              />
            )}

            {view === 'players' && (
              <PlayersView
                players={players}
                onSavePlayers={handleSavePlayers}
                onBack={() => setView('top')}
              />
            )}

            {view === 'setup' && (
              <SessionSetupView
                players={players}
                rules={rules}
                onStartSession={handleStartSession}
                onBack={() => setView('top')}
                onGoToPlayers={() => setView('players')}
              />
            )}

            {view === 'scoreboard' && activeDraft && (
              <ScoreboardView
                draft={activeDraft}
                players={players}
                onUpdateDraft={handleUpdateDraft}
                onEnterEditMode={handleEnterEditMode}
                onBackFromView={handleBackFromView}
                onFinalizeSession={handleFinalizeSession}
                onDeleteSession={handleDeleteHistorySession}
                onDiscardDraft={handleDiscardDraft}
              />
            )}

            {view === 'history' && (
              <HistoryView
                players={players}
                dailyRecords={dailyRecords}
                gameDetails={gameDetails}
                currentRules={rules}
                onViewSession={handleViewHistorySession}
                onBack={() => setView('top')}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
