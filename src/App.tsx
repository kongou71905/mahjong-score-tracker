import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Settings2 } from 'lucide-react';
import { ConnectionView } from './components/ConnectionView';
import { HistoryView } from './components/HistoryView';
import { PlayersView } from './components/PlayersView';
import { RuleSettingsView } from './components/RuleSettingsView';
import { ScoreboardView } from './components/ScoreboardView';
import { SessionSetupView } from './components/SessionSetupView';
import { TopView } from './components/TopView';
import {
  applyQueryGasUrlOnStartup,
  clearGasUrlFromAddressBar,
  clearNewSessionDraft,
  deleteSessionApi,
  fetchInitialData,
  getNewSessionDraft,
  getSavedGasUrl,
  getStorageMode,
  matchesStoredSession,
  readQueryGasUrl,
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
  SessionRecord,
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
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [dailyRecords, setDailyRecords] = useState<DailyRecord[]>([]);
  const [gameDetails, setGameDetails] = useState<GameDetail[]>([]);
  const [rules, setRules] = useState<RuleConfig>(DEFAULT_RULE_CONFIG);
  const [activeDraft, setActiveDraft] = useState<SessionDraft | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [queryNotice, setQueryNotice] = useState<string | null>(null);

  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [retryAfterMutation, setRetryAfterMutation] = useState<'top' | 'history' | null>(null);
  const committedDraftIds = useRef(new Set<string>());

  const applyData = useCallback((data: InitialDataPayload) => {
    setPlayers(data.players);
    setSessions(data.sessions);
    setDailyRecords(data.daily_records);
    setGameDetails(data.game_details);
    setRules(parseSettingsRowsToRuleConfig(data.settings));
  }, []);

  const loadData = useCallback(
    async (mode: StorageMode, url: string, restoreDraftOnLoad: boolean, destination: 'top' | 'history' = 'top') => {
      setLoading(true);
      setBootError(null);
      try {
        applyData(await fetchInitialData(mode, url));
        setRetryAfterMutation(null);
        if (restoreDraftOnLoad) {
          setActiveDraft(null);
          try {
            const newDraft = getNewSessionDraft(mode, url);
            if (newDraft && !committedDraftIds.current.has(newDraft.session_id)) {
              setActiveDraft(newDraft);
              setView('scoreboard');
              return;
            }
          } catch (err) {
            setStorageNotice((notice) => notice ?? (
              err instanceof Error ? err.message : '未確定の対局を復元できませんでした。'
            ));
          }
        }
        setView(destination);
      } catch (err) {
        const message = err instanceof Error ? err.message : '初期データの読み込みに失敗しました。';
        if (!restoreDraftOnLoad) setView(destination);
        setBootError(message);
      } finally {
        setLoading(false);
      }
    },
    [applyData]
  );

  const startup = useCallback(() => {
    let storageFailed = false;
    function readStartupValue<T>(read: () => T, fallback: T): T {
      try {
        return read();
      } catch {
        storageFailed = true;
        return fallback;
      }
    }

    const query = readQueryGasUrl();
    readStartupValue(applyQueryGasUrlOnStartup, null);
    const savedMode = readStartupValue(getStorageMode, null);
    const savedUrl = readStartupValue(getSavedGasUrl, '');
    const mode = query.url ? 'gas' : savedMode ?? (savedUrl ? 'gas' : null);
    const url = query.url ?? savedUrl;
    setQueryNotice(query.error ?? null);
    setStorageNotice(storageFailed ? 'ブラウザの保存設定にアクセスできませんでした。ブラウザの設定を確認して再試行してください。' : null);
    setModeState(mode);
    setGasUrlState(url);

    if (!mode || (mode === 'gas' && !url)) {
      setBootError(null);
      setLoading(false);
      setView('connection');
      return;
    }

    void loadData(mode, url, true);
  }, [loadData]);

  useEffect(() => {
    startup();
  }, [startup]);

  const handleSaveGasConnection = async (nextUrl: string) => {
    const prevUrl = getSavedGasUrl();
    if (prevUrl !== nextUrl) {
      clearNewSessionDraft();
      setActiveDraft(null);
    }
    setSavedGasUrl(nextUrl);
    setGasUrlState(nextUrl);
    setModeState('gas');
    setQueryNotice(null);
    setStorageNotice(null);
    syncGasUrlToAddressBar(nextUrl);
    await loadData('gas', nextUrl, true);
  };

  const handleUseLocalMode = async () => {
    setStorageMode('local');
    setModeState('local');
    setQueryNotice(null);
    setStorageNotice(null);
    clearGasUrlFromAddressBar();
    await loadData('local', '', true);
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
    if (!storageMode) return;
    saveNewSessionDraft(draft, storageMode, gasUrl);
    setActiveDraft(draft);
    setView('scoreboard');
  };

  const handleUpdateDraft = (nextDraft: SessionDraft) => {
    if (!storageMode) throw new Error('保存先が設定されていません。');
    if (nextDraft.mode === 'new') {
      saveNewSessionDraft(nextDraft, storageMode, gasUrl);
    }
    setActiveDraft(nextDraft);
  };

  const refreshAfterMutation = (mode: StorageMode, destination: 'top' | 'history') => {
    setActiveDraft(null);
    setView(destination);
    setRetryAfterMutation(destination);
    return loadData(mode, gasUrl, false, destination);
  };

  const handleFinalizeSession = async (draft: SessionDraft) => {
    if (!storageMode) return;
    const payload = buildSessionSavePayload(draft, players);
    if (draft.mode === 'edit') {
      await updateSessionApi(storageMode, gasUrl, payload);
    } else {
      const result = await saveSessionApi(storageMode, gasUrl, payload);
      if (result.skipped) {
        const data = await fetchInitialData(storageMode, gasUrl);
        if (!matchesStoredSession(data, payload)) {
          throw new Error('同じ対局IDの保存済みデータが不完全か、送信内容と一致しません。未確定の対局は保持されました。');
        }
        applyData(data);
        setActiveDraft(null);
        setView('top');
      }
      committedDraftIds.current.add(draft.session_id);
      try {
        clearNewSessionDraft();
      } catch {
        setStorageNotice('対局は保存されましたが、ブラウザの一時バックアップを削除できませんでした。');
      }
      if (result.skipped) return;
    }
    await refreshAfterMutation(storageMode, draft.mode === 'edit' ? 'history' : 'top');
  };

  const handleDiscardDraft = () => {
    if (activeDraft?.mode === 'edit') {
      setActiveDraft(null);
      setView('history');
    } else {
      clearNewSessionDraft();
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
    setSessions((rows) => rows.filter((row) => row.session_id !== sessionId));
    setDailyRecords((rows) => rows.filter((row) => row.session_id !== sessionId));
    setGameDetails((rows) => rows.filter((row) => row.session_id !== sessionId));
    await refreshAfterMutation(storageMode, 'history');
  };

  const activePlayerCount = useMemo(
    () => players.filter((p) => p.is_active).length,
    [players]
  );

  const sessionCount = useMemo(
    () =>
      new Set([
        ...sessions.map((s) => s.session_id),
        ...dailyRecords.map((r) => r.session_id),
      ]).size,
    [sessions, dailyRecords]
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

        {storageNotice && (
          <div role="alert" className="surface-card p-3 text-sm">
            {storageNotice}
            {!storageMode && !loading && (
              <button type="button" className="btn btn-ghost" onClick={startup}>再試行</button>
            )}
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
              {retryAfterMutation ? '変更は保存されましたが、再読込に失敗しました' : 'データの読み込みに失敗しました'}
            </h2>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              {bootError}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {storageMode && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    if (retryAfterMutation) void loadData(storageMode, gasUrl, false, retryAfterMutation);
                    else startup();
                  }}
                >
                  <RefreshCw size={16} />
                  <span>再試行</span>
                </button>
              )}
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
                sessions={sessions}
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
