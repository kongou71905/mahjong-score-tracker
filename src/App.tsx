import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Settings2, X } from 'lucide-react';
import { ConnectionView } from './components/ConnectionView';
import { HistoryView } from './components/HistoryView';
import { PlayersView } from './components/PlayersView';
import { RuleSettingsView } from './components/RuleSettingsView';
import { ScoreboardView } from './components/ScoreboardView';
import { SessionSetupView } from './components/SessionSetupView';
import { TopView } from './components/TopView';
import {
  ClearDraftResult,
  applyQueryGasUrlOnStartup,
  clearEditSessionDraft,
  clearGasUrlFromAddressBar,
  clearNewSessionDraft,
  deleteSessionApi,
  doesSessionMatchSavedData,
  extractSessionSnapshot,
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
  SessionSnapshot,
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

  const fetchGenerationRef = useRef<number>(0);
  const connectionGenerationRef = useRef<number>(0);
  const loadRequestRef = useRef<number>(0);
  const syncRequestRef = useRef<number>(0);
  const activeTargetRef = useRef<{ mode: StorageMode | null; gasUrl: string }>({
    mode: null,
    gasUrl: '',
  });

  const isCurrentTarget = useCallback(
    (mode: StorageMode, url: string) =>
      activeTargetRef.current.mode === mode &&
      activeTargetRef.current.gasUrl === (mode === 'gas' ? url : ''),
    []
  );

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
      const normalizedUrl = mode === 'gas' ? url : '';
      const reqGen = ++fetchGenerationRef.current;
      const loadToken = ++loadRequestRef.current;
      setLoading(true);
      setBootError(null);
      try {
        const data = await fetchInitialData(mode, normalizedUrl);
        if (
          fetchGenerationRef.current !== reqGen ||
          !isCurrentTarget(mode, normalizedUrl)
        ) {
          return;
        }
        applyFetchedData(data, mode, normalizedUrl, restoreDraftOnLoad);
      } catch (err) {
        if (
          fetchGenerationRef.current !== reqGen ||
          !isCurrentTarget(mode, normalizedUrl)
        ) {
          return;
        }
        setBootError(
          err instanceof Error
            ? err.message
            : '初期データの読み込みに失敗しました。'
        );
      } finally {
        if (loadRequestRef.current === loadToken) {
          setLoading(false);
        }
      }
    },
    [applyFetchedData, isCurrentTarget]
  );

  const runStartup = useCallback(() => {
    ++connectionGenerationRef.current;
    ++fetchGenerationRef.current;
    ++loadRequestRef.current;
    ++syncRequestRef.current;
    setLoading(true);
    setSyncing(false);
    setBootError(null);
    try {
      const queryResult = applyQueryGasUrlOnStartup();
      if (queryResult.error) {
        setQueryNotice(queryResult.error);
      }
      const mode = getStorageMode();
      const savedUrl = getSavedGasUrl();
      const normalizedUrl = mode === 'gas' ? savedUrl : '';
      activeTargetRef.current = { mode, gasUrl: normalizedUrl };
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
    const connGen = ++connectionGenerationRef.current;
    const data = await fetchInitialData('gas', trimmedUrl);
    if (connectionGenerationRef.current !== connGen) return;

    if (storageMode === 'gas' && gasUrl !== trimmedUrl) {
      clearEditSessionDraft();
    }
    ++fetchGenerationRef.current;
    ++loadRequestRef.current;
    ++syncRequestRef.current;
    setSavedGasUrl(trimmedUrl);
    activeTargetRef.current = { mode: 'gas', gasUrl: trimmedUrl };
    setGasUrlState(trimmedUrl);
    setModeState('gas');
    setLoading(false);
    setBootError(null);
    setSyncing(false);
    setQueryNotice(null);
    setDraftNotice(null);
    syncGasUrlToAddressBar(trimmedUrl);
    applyFetchedData(data, 'gas', trimmedUrl, true);
  };

  const handleUseLocalMode = async () => {
    const connGen = ++connectionGenerationRef.current;
    const data = await fetchInitialData('local', '');
    if (connectionGenerationRef.current !== connGen) return;

    ++fetchGenerationRef.current;
    ++loadRequestRef.current;
    ++syncRequestRef.current;
    setStorageMode('local');
    activeTargetRef.current = { mode: 'local', gasUrl: '' };
    setModeState('local');
    setLoading(false);
    setBootError(null);
    setSyncing(false);
    setQueryNotice(null);
    setDraftNotice(null);
    clearGasUrlFromAddressBar();
    applyFetchedData(data, 'local', '', true);
  };

  const handleSaveRules = async (nextRules: RuleConfig) => {
    if (!storageMode) return;
    const reqTargetMode = storageMode;
    const reqTargetUrl = storageMode === 'gas' ? gasUrl : '';
    const rows = ruleConfigToSettingsRows(nextRules);
    const savedRows = await saveSettingsApi(reqTargetMode, reqTargetUrl, rows);
    if (!isCurrentTarget(reqTargetMode, reqTargetUrl)) return;
    ++fetchGenerationRef.current;
    setRules(parseSettingsRowsToRuleConfig(savedRows));
    setView('top');
  };

  const handleSavePlayers = async (
    payload: { player_id: string; name: string; is_active: boolean }[]
  ) => {
    if (!storageMode) return;
    const reqTargetMode = storageMode;
    const reqTargetUrl = storageMode === 'gas' ? gasUrl : '';
    const updated = await savePlayersApi(reqTargetMode, reqTargetUrl, payload);
    if (!isCurrentTarget(reqTargetMode, reqTargetUrl)) return;
    ++fetchGenerationRef.current;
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

  const getDraftClearNotice = (
    result: ClearDraftResult | null,
    context: 'finalize' | 'discard'
  ): string | null => {
    if (!result || result.cleared || result.reason === 'not_found') {
      return null;
    }
    if (result.reason === 'mismatch_revision') {
      return context === 'finalize'
        ? '対局の保存は完了しましたが、別タブで更新された下書きがブラウザに残っているため自動削除しませんでした。必要に応じて別タブ側を確認・破棄してください。'
        : 'この画面の対局を終了しましたが、別タブで更新された新しい下書きがブラウザに残っているため削除しませんでした。必要に応じて別タブ側を確認・破棄してください。';
    }
    if (result.reason === 'error') {
      return context === 'finalize'
        ? '対局の保存は完了しましたが、一時バックアップ（下書き）の削除に失敗しました。'
        : 'この画面の対局を終了しましたが、一時バックアップ（下書き）の削除に失敗しました。';
    }
    return null;
  };

  const handleFinalizeSession = async (
    draft: SessionDraft,
    options?: { forceOverwrite?: boolean; expectedBaseline?: SessionSnapshot }
  ): Promise<{
    conflict?: boolean;
    message?: string;
    conflictBaseline?: SessionSnapshot;
  } | void> => {
    if (!storageMode) return;
    const reqMode = storageMode;
    const reqUrl = storageMode === 'gas' ? gasUrl : '';
    const payload = buildSessionSavePayload(draft, players);
    let prefetchedData: InitialDataPayload | null = null;
    let clearResult: ClearDraftResult | null = null;

    if (draft.mode === 'edit' || options?.forceOverwrite) {
      const expectedBaseline =
        draft.mode === 'edit' ? draft.baseline : options?.expectedBaseline;
      if (!expectedBaseline) {
        throw new Error(
          '更新前の基準データが取得できていないため更新できません。画面を再読込してください。'
        );
      }
      await updateSessionApi(reqMode, reqUrl, payload, expectedBaseline);
      if (draft.mode === 'edit') {
        clearEditSessionDraft();
      } else {
        clearResult = clearNewSessionDraft({
          sessionId: draft.session_id,
          revision: draft.revision,
          target: { mode: reqMode, gasUrl: reqUrl },
        });
      }
    } else {
      const res = await saveSessionApi(reqMode, reqUrl, payload);
      if (res.skipped) {
        const latest = await fetchInitialData(reqMode, reqUrl);
        if (!isCurrentTarget(reqMode, reqUrl)) return;
        if (!doesSessionMatchSavedData(latest, payload)) {
          return {
            conflict: true,
            message:
              '同じ対局IDのデータがすでに保存されており、今回の内容と一致しません。\n別タブでの保存、または前回の不完全な保存が残っている可能性があります。\n\n下書きは保持されています。今回の入力内容で上書き更新しますか？',
            conflictBaseline: extractSessionSnapshot(latest, draft.session_id),
          };
        }
        prefetchedData = latest;
      }
      clearResult = clearNewSessionDraft({
        sessionId: draft.session_id,
        revision: draft.revision,
        target: { mode: reqMode, gasUrl: reqUrl },
      });
    }

    if (!isCurrentTarget(reqMode, reqUrl)) return;

    setDraftNotice(getDraftClearNotice(clearResult, 'finalize'));
    applyLocalSessionWrite(payload);
    setActiveDraft(null);
    setView(draft.mode === 'edit' ? 'history' : 'top');

    const syncGen = ++fetchGenerationRef.current;
    try {
      const refreshed =
        prefetchedData ?? (await fetchInitialData(reqMode, reqUrl));
      if (
        fetchGenerationRef.current !== syncGen ||
        !isCurrentTarget(reqMode, reqUrl)
      ) {
        return;
      }
      setPlayers(refreshed.players);
      setDailyRecords(refreshed.daily_records);
      setGameDetails(refreshed.game_details);
      setRules(parseSettingsRowsToRuleConfig(refreshed.settings));
      setSyncNotice(null);
    } catch {
      if (
        fetchGenerationRef.current !== syncGen ||
        !isCurrentTarget(reqMode, reqUrl)
      ) {
        return;
      }
      setSyncNotice(
        '対局データの保存は完了しましたが、最新一覧の再取得に失敗しました。通信状況を確認して「再同期」を押してください。'
      );
    }
  };

  const handleDiscardDraft = () => {
    if (activeDraft?.mode === 'edit') {
      clearEditSessionDraft();
      setDraftNotice(null);
      setActiveDraft(null);
      setView('history');
    } else {
      let clearResult: ClearDraftResult | null = null;
      if (activeDraft && storageMode) {
        clearResult = clearNewSessionDraft({
          sessionId: activeDraft.session_id,
          revision: activeDraft.revision,
          target: { mode: storageMode, gasUrl },
        });
      }
      setDraftNotice(getDraftClearNotice(clearResult, 'discard'));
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
    const reqMode = storageMode;
    const reqUrl = storageMode === 'gas' ? gasUrl : '';
    await deleteSessionApi(reqMode, reqUrl, sessionId);
    if (!isCurrentTarget(reqMode, reqUrl)) return;

    clearEditSessionDraft();
    setDailyRecords((prev) => prev.filter((r) => r.session_id !== sessionId));
    setGameDetails((prev) => prev.filter((g) => g.session_id !== sessionId));
    setActiveDraft(null);
    setView('history');

    const syncGen = ++fetchGenerationRef.current;
    try {
      const refreshed = await fetchInitialData(reqMode, reqUrl);
      if (
        fetchGenerationRef.current !== syncGen ||
        !isCurrentTarget(reqMode, reqUrl)
      ) {
        return;
      }
      setPlayers(refreshed.players);
      setDailyRecords(refreshed.daily_records);
      setGameDetails(refreshed.game_details);
      setRules(parseSettingsRowsToRuleConfig(refreshed.settings));
      setSyncNotice(null);
    } catch {
      if (
        fetchGenerationRef.current !== syncGen ||
        !isCurrentTarget(reqMode, reqUrl)
      ) {
        return;
      }
      setSyncNotice(
        '対局データの削除は完了しましたが、最新一覧の再取得に失敗しました。通信状況を確認して「再同期」を押してください。'
      );
    }
  };

  const handleRetrySync = async () => {
    if (!storageMode || syncing) return;
    const reqMode = storageMode;
    const reqUrl = storageMode === 'gas' ? gasUrl : '';
    const syncGen = ++fetchGenerationRef.current;
    const syncToken = ++syncRequestRef.current;
    setSyncing(true);
    try {
      const refreshed = await fetchInitialData(reqMode, reqUrl);
      if (
        fetchGenerationRef.current !== syncGen ||
        !isCurrentTarget(reqMode, reqUrl)
      ) {
        return;
      }
      setPlayers(refreshed.players);
      setDailyRecords(refreshed.daily_records);
      setGameDetails(refreshed.game_details);
      setRules(parseSettingsRowsToRuleConfig(refreshed.settings));
      setSyncNotice(null);
    } catch (err) {
      if (
        fetchGenerationRef.current !== syncGen ||
        !isCurrentTarget(reqMode, reqUrl)
      ) {
        return;
      }
      setSyncNotice(
        err instanceof Error
          ? `最新一覧の再取得に失敗しました: ${err.message}`
          : '最新一覧の再取得に失敗しました。通信状況を確認して再度「再同期」を押してください。'
      );
    } finally {
      if (syncRequestRef.current === syncToken) {
        setSyncing(false);
      }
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
