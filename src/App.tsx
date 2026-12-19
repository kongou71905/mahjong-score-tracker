import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, Settings2, X } from 'lucide-react';
import { ConfirmModal } from './components/ConfirmModal';
import { ConnectionView } from './components/ConnectionView';
import { HistoryView } from './components/HistoryView';
import { PlayersView } from './components/PlayersView';
import { RuleSettingsView } from './components/RuleSettingsView';
import { ScoreboardView } from './components/ScoreboardView';
import { SessionSetupView } from './components/SessionSetupView';
import { TopView } from './components/TopView';
import { useMultiTabLock } from './hooks/useMultiTabLock';
import {
  ApiError,
  clearGasConnection,
  clearGasUrlFromAddressBar,
  clearNewSessionDraft,
  clearWritePasscode,
  deleteSessionApi,
  fetchInitialData,
  getNewSessionDraft,
  getRawNewDraftEnvelope,
  getSavedGasUrl,
  getSavedWritePasscode,
  isApiAuthError,
  readQueryGasUrl,
  resetDemoDb,
  saveNewSessionDraft,
  savePlayersApi,
  saveSessionApi,
  saveSettingsApi,
  saveWritePasscode,
  setSavedGasUrl,
  syncGasUrlToAddressBar,
  updateSessionApi,
  verifyPasscodeApi,
} from './services/api';
import {
  AppView,
  AuthMode,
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
  const { isLocked: isTabLocked, takeOver: handleTakeOverTab } =
    useMultiTabLock();

  const [view, setView] = useState<AppView>('top');
  const [storageMode, setModeState] = useState<StorageMode | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>('readonly');
  const [gasUrl, setGasUrlState] = useState<string>('');
  const [writePasscode, setWritePasscode] = useState<string>('');

  const [players, setPlayers] = useState<Player[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [dailyRecords, setDailyRecords] = useState<DailyRecord[]>([]);
  const [gameDetails, setGameDetails] = useState<GameDetail[]>([]);
  const [rules, setRules] = useState<RuleConfig>(DEFAULT_RULE_CONFIG);
  const [activeDraft, setActiveDraft] = useState<SessionDraft | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [writeBusy, setWriteBusy] = useState<boolean>(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [versionMismatchError, setVersionMismatchError] = useState<
    string | null
  >(null);
  const [queryNotice, setQueryNotice] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);

  // OKのみの警告ダイアログ（下書き破棄・認証失効案内など）
  const [alertDialog, setAlertDialog] = useState<{
    title: string;
    message: string;
  } | null>(null);

  // トップビュー「成績入力」押下時の下書き再開/破棄確認ダイアログ
  const [resumeDraftPromptOpen, setResumeDraftPromptOpen] = useState(false);

  const fetchGenerationRef = useRef<number>(0);
  const connectionGenerationRef = useRef<number>(0);
  const loadRequestRef = useRef<number>(0);
  const syncRequestRef = useRef<number>(0);
  const readAbortRef = useRef<AbortController | null>(null);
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

  const cancelPendingReads = useCallback(() => {
    readAbortRef.current?.abort();
    readAbortRef.current = null;
  }, []);

  const hasMatchingSavedDraft = useMemo(() => {
    if (storageMode !== 'gas' || !gasUrl) return false;
    const env = getRawNewDraftEnvelope();
    return Boolean(env && env.gas_url === gasUrl.trim());
  }, [storageMode, gasUrl, view, activeDraft]);

  const applyFetchedData = useCallback(
    (
      data: InitialDataPayload,
      mode: StorageMode,
      url: string,
      resolvedAuthMode: AuthMode,
      options: { autoResumeIfWrite: boolean }
    ) => {
      setPlayers(data.players);
      setSessions(data.sessions);
      setDailyRecords(data.daily_records);
      setGameDetails(data.game_details);
      setRules(parseSettingsRowsToRuleConfig(data.settings));
      setSyncNotice(null);
      setVersionMismatchError(null);

      if (mode === 'gas' && resolvedAuthMode === 'write' && options.autoResumeIfWrite) {
        const restored = getNewSessionDraft(url);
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
    async (
      mode: StorageMode,
      url: string,
      resolvedAuthMode: AuthMode,
      options: { autoResumeIfWrite: boolean }
    ) => {
      cancelPendingReads();
      const normalizedUrl = mode === 'gas' ? url.trim() : '';
      const reqGen = ++fetchGenerationRef.current;
      const loadToken = ++loadRequestRef.current;
      const controller = new AbortController();
      readAbortRef.current = controller;

      setLoading(true);
      setBootError(null);
      try {
        const data = await fetchInitialData(mode, normalizedUrl, controller.signal);
        if (
          fetchGenerationRef.current !== reqGen ||
          !isCurrentTarget(mode, normalizedUrl)
        ) {
          return;
        }
        applyFetchedData(data, mode, normalizedUrl, resolvedAuthMode, options);
      } catch (err) {
        if (err instanceof ApiError && err.isAborted) return;
        if (
          fetchGenerationRef.current !== reqGen ||
          !isCurrentTarget(mode, normalizedUrl)
        ) {
          return;
        }
        if (err instanceof ApiError && err.isVersionMismatch) {
          setVersionMismatchError(err.message);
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
          if (readAbortRef.current === controller) {
            readAbortRef.current = null;
          }
        }
      }
    },
    [applyFetchedData, cancelPendingReads, isCurrentTarget]
  );

  const runStartup = useCallback(() => {
    cancelPendingReads();
    ++connectionGenerationRef.current;
    ++fetchGenerationRef.current;
    ++loadRequestRef.current;
    ++syncRequestRef.current;
    setLoading(true);
    setSyncing(false);
    setBootError(null);
    setVersionMismatchError(null);
    setQueryNotice(null);

    try {
      const queryInfo = readQueryGasUrl();
      let targetUrl = getSavedGasUrl();
      const existingDraftEnv = getRawNewDraftEnvelope();

      if (queryInfo.hasParam) {
        if (queryInfo.error) {
          setQueryNotice(queryInfo.error);
        } else if (queryInfo.gasUrl) {
          const prevUrl = targetUrl;
          targetUrl = queryInfo.gasUrl;

          // 別の ?gasUrl=... で起動された場合は既存パスコードをクリア
          if (prevUrl !== targetUrl) {
            clearWritePasscode();
          }

          // 下書きの gas_url と一致しない場合は警告表示のうえ破棄（キャンセルなし）
          if (existingDraftEnv && existingDraftEnv.gas_url !== targetUrl) {
            clearNewSessionDraft();
            setAlertDialog({
              title: '未確定の対局データを破棄しました',
              message:
                '起動URLの接続先が以前と異なるため、別の接続先で入力中だった未確定の対局データを破棄しました。',
            });
          }

          setSavedGasUrl(targetUrl);
        }
      } else if (targetUrl && existingDraftEnv && existingDraftEnv.gas_url !== targetUrl) {
        // 通常起動でも下書きと接続先URLが不一致なら警告表示のうえ破棄
        clearNewSessionDraft();
        setAlertDialog({
          title: '未確定の対局データを破棄しました',
          message:
            '接続先が変更されているため、別の接続先で入力中だった未確定の対局データを破棄しました。',
        });
      }

      if (!targetUrl) {
        activeTargetRef.current = { mode: null, gasUrl: '' };
        setModeState(null);
        setGasUrlState('');
        setAuthMode('readonly');
        setWritePasscode('');
        setLoading(false);
        setView('connection');
        return;
      }

      activeTargetRef.current = { mode: 'gas', gasUrl: targetUrl };
      setModeState('gas');
      setGasUrlState(targetUrl);

      const savedPasscode = getSavedWritePasscode(targetUrl);

      void (async () => {
        let resolvedAuth: AuthMode = 'readonly';
        let activePasscode = '';

        if (savedPasscode) {
          try {
            await verifyPasscodeApi(targetUrl, savedPasscode);
            resolvedAuth = 'write';
            activePasscode = savedPasscode;
          } catch (err) {
            if (err instanceof ApiError && err.isVersionMismatch) {
              setVersionMismatchError(err.message);
              setLoading(false);
              return;
            }
            // 認証失効・未設定時は保存パスコードをクリアして閲覧専用へフォールバック
            if (isApiAuthError(err)) {
              clearWritePasscode();
            }
            resolvedAuth = 'readonly';
            activePasscode = '';
          }
        }

        if (!isCurrentTarget('gas', targetUrl)) return;
        setAuthMode(resolvedAuth);
        setWritePasscode(activePasscode);
        await loadData('gas', targetUrl, resolvedAuth, {
          autoResumeIfWrite: true,
        });
      })();
    } catch (err) {
      setBootError(
        err instanceof Error
          ? err.message
          : 'ブラウザの保存領域（localStorage）へのアクセスに失敗しました。プライベートブラウズ設定や権限を確認してください。'
      );
      setLoading(false);
    }
  }, [cancelPendingReads, isCurrentTarget, loadData]);

  useEffect(() => {
    runStartup();
    return () => {
      cancelPendingReads();
    };
  }, [runStartup, cancelPendingReads]);

  // 接続設定から「保存して開始」
  const handleSaveGasConnection = async (
    nextUrl: string,
    options: { authMode: AuthMode; passcode: string }
  ) => {
    const trimmedUrl = nextUrl.trim();
    cancelPendingReads();
    const connGen = ++connectionGenerationRef.current;

    const data = await fetchInitialData('gas', trimmedUrl);
    if (connectionGenerationRef.current !== connGen) return;

    // 既存下書きが別GAS URL向けなら警告表示のうえ破棄（キャンセルなし）
    const existingDraft = getRawNewDraftEnvelope();
    if (existingDraft && existingDraft.gas_url !== trimmedUrl) {
      clearNewSessionDraft();
      setAlertDialog({
        title: '未確定の対局データを破棄しました',
        message:
          '接続先が変更されたため、別の接続先で入力中だった未確定の対局データを破棄しました。',
      });
    }

    setSavedGasUrl(trimmedUrl);
    if (options.authMode === 'write' && options.passcode) {
      saveWritePasscode(trimmedUrl, options.passcode);
    } else {
      clearWritePasscode();
    }

    ++fetchGenerationRef.current;
    ++loadRequestRef.current;
    ++syncRequestRef.current;
    activeTargetRef.current = { mode: 'gas', gasUrl: trimmedUrl };
    setGasUrlState(trimmedUrl);
    setModeState('gas');
    setAuthMode(options.authMode);
    setWritePasscode(options.authMode === 'write' ? options.passcode : '');
    setLoading(false);
    setBootError(null);
    setVersionMismatchError(null);
    setSyncing(false);
    setQueryNotice(null);
    setDraftNotice(null);
    syncGasUrlToAddressBar(trimmedUrl);
    // 接続設定経由で再認証した場合はトップビューへ戻す（下書きは保持され「成績入力」から再開可）
    applyFetchedData(data, 'gas', trimmedUrl, options.authMode, {
      autoResumeIfWrite: false,
    });
  };

  // 体験モードへ切替（localStorage 3キーをすべて破棄 & ?gasUrl= 除去）
  const handleUseDemoMode = async () => {
    cancelPendingReads();
    const connGen = ++connectionGenerationRef.current;
    resetDemoDb();
    const data = await fetchInitialData('demo', '');
    if (connectionGenerationRef.current !== connGen) return;

    const existingDraft = getRawNewDraftEnvelope();
    if (existingDraft) {
      setAlertDialog({
        title: '未確定の対局データを破棄しました',
        message:
          '体験モードに切り替えたため、入力中だった未確定の対局データを破棄しました。',
      });
    }
    clearGasConnection();
    clearGasUrlFromAddressBar();

    ++fetchGenerationRef.current;
    ++loadRequestRef.current;
    ++syncRequestRef.current;
    activeTargetRef.current = { mode: 'demo', gasUrl: '' };
    setModeState('demo');
    setGasUrlState('');
    setAuthMode('write');
    setWritePasscode('');
    setLoading(false);
    setBootError(null);
    setVersionMismatchError(null);
    setSyncing(false);
    setQueryNotice(null);
    setDraftNotice(null);
    applyFetchedData(data, 'demo', '', 'write', { autoResumeIfWrite: false });
  };

  const handleAuthFailureDowngrade = useCallback(
    (context: 'new_session' | 'past_edit' | 'past_delete' | 'settings' | 'players', errorMsg: string) => {
      clearWritePasscode();
      setAuthMode('readonly');
      setWritePasscode('');

      if (context === 'new_session') {
        setAlertDialog({
          title: '書き込み認証の有効期限・設定が変更されました',
          message: `${errorMsg}\n\n閲覧専用モードへ切り替えました。入力中の新規対局データ（下書き）は保持されています。\n「接続設定」からパスコードを再入力すると、「成績入力」から再開して保存できます。`,
        });
        setView('top');
        return;
      }

      if (context === 'past_edit') {
        // メモリ上の未保存編集内容を破棄し、該当セッションの閲覧モードへ戻す
        setActiveDraft((prev) => {
          if (!prev) return null;
          const origSession = sessions.find((s) => s.session_id === prev.session_id);
          if (!origSession) return null;
          const recs = dailyRecords.filter((r) => r.session_id === origSession.session_id);
          const details = gameDetails.filter((g) => g.session_id === origSession.session_id);
          const chips: Record<string, number> = {};
          recs.forEach((r) => {
            chips[r.player_id] = r.chip_diff;
          });
          const gMap = new Map<number, GameDetail[]>();
          details.forEach((d) => {
            const list = gMap.get(d.game_number) ?? [];
            list.push(d);
            gMap.set(d.game_number, list);
          });
          return {
            ...prev,
            mode: 'view',
            memo: origSession.memo,
            revision: origSession.revision,
            chips,
            games: Array.from(gMap.entries())
              .sort((a, b) => a[0] - b[0])
              .map(([num, list]) => ({ game_number: num, details: list })),
          };
        });
        setAlertDialog({
          title: '書き込み認証エラー',
          message: `${errorMsg}\n\n未保存の編集内容を破棄し、閲覧専用モードへ戻りました。再編集する場合は「接続設定」でパスコードを再入力してください。`,
        });
        return;
      }

      if (context === 'past_delete') {
        setActiveDraft(null);
        setView('history');
        setAlertDialog({
          title: '書き込み認証エラー',
          message: `${errorMsg}\n\n閲覧専用モードへ切り替えました。削除する場合は「接続設定」でパスコードを再入力してから再度お試しください。`,
        });
        return;
      }

      setView('top');
      setAlertDialog({
        title: '書き込み認証エラー',
        message: `${errorMsg}\n\n閲覧専用モードへ切り替えました。変更を保存する場合は「接続設定」でパスコードを再入力してください。`,
      });
    },
    [sessions, dailyRecords, gameDetails]
  );

  const handleSaveRules = async (nextRules: RuleConfig) => {
    if (!storageMode) return;
    if (storageMode === 'gas' && authMode === 'readonly') return;
    const reqTargetMode = storageMode;
    const reqTargetUrl = storageMode === 'gas' ? gasUrl : '';
    const rows = ruleConfigToSettingsRows(nextRules);

    setWriteBusy(true);
    try {
      const savedRows = await saveSettingsApi(
        reqTargetMode,
        reqTargetUrl,
        writePasscode,
        rows
      );
      if (!isCurrentTarget(reqTargetMode, reqTargetUrl)) return;
      ++fetchGenerationRef.current;
      setRules(parseSettingsRowsToRuleConfig(savedRows));
      setView('top');
    } catch (err) {
      if (err instanceof ApiError && err.isVersionMismatch) {
        setVersionMismatchError(err.message);
        return;
      }
      if (isApiAuthError(err)) {
        handleAuthFailureDowngrade('settings', err.message);
        return;
      }
      throw err;
    } finally {
      setWriteBusy(false);
    }
  };

  const handleSavePlayers = async (
    payload: { player_id: string; name: string; is_active: boolean }[]
  ) => {
    if (!storageMode) return;
    if (storageMode === 'gas' && authMode === 'readonly') return;
    const reqTargetMode = storageMode;
    const reqTargetUrl = storageMode === 'gas' ? gasUrl : '';

    setWriteBusy(true);
    try {
      const updated = await savePlayersApi(
        reqTargetMode,
        reqTargetUrl,
        writePasscode,
        payload
      );
      if (!isCurrentTarget(reqTargetMode, reqTargetUrl)) return;
      ++fetchGenerationRef.current;
      setPlayers(updated);
    } catch (err) {
      if (err instanceof ApiError && err.isVersionMismatch) {
        setVersionMismatchError(err.message);
        return;
      }
      if (isApiAuthError(err)) {
        handleAuthFailureDowngrade('players', err.message);
        return;
      }
      throw err;
    } finally {
      setWriteBusy(false);
    }
  };

  const handleTopNavigate = (nextView: AppView) => {
    if (nextView === 'setup') {
      if (storageMode === 'gas' && authMode === 'readonly') return;
      if (storageMode === 'gas' && gasUrl) {
        const existing = getRawNewDraftEnvelope();
        if (existing && existing.gas_url === gasUrl.trim()) {
          setResumeDraftPromptOpen(true);
          return;
        }
      }
    }
    if (nextView === 'players' && storageMode === 'gas' && authMode === 'readonly') {
      return;
    }
    setView(nextView);
  };

  const handleResumeDraftFromPrompt = () => {
    setResumeDraftPromptOpen(false);
    if (!gasUrl) return;
    const restored = getNewSessionDraft(gasUrl);
    if (restored.draft) {
      setActiveDraft(restored.draft);
      setView('scoreboard');
    } else {
      if (restored.error) setDraftNotice(restored.error);
      setView('setup');
    }
  };

  const handleDiscardAndStartNewFromPrompt = () => {
    setResumeDraftPromptOpen(false);
    clearNewSessionDraft();
    setDraftNotice(null);
    setView('setup');
  };

  const handleStartSession = (draft: SessionDraft) => {
    if (storageMode === 'gas' && gasUrl) {
      const result = saveNewSessionDraft(draft, gasUrl);
      setDraftNotice(result.error ?? null);
      setActiveDraft(result.draft);
    } else {
      // 体験モード時は localStorage に保存しない
      setActiveDraft(draft);
    }
    setView('scoreboard');
  };

  const handleUpdateDraft = (nextDraft: SessionDraft) => {
    if (nextDraft.mode === 'new' && storageMode === 'gas' && gasUrl) {
      const result = saveNewSessionDraft(nextDraft, gasUrl);
      setDraftNotice(result.error ?? null);
      setActiveDraft(result.draft);
    } else {
      setActiveDraft(nextDraft);
    }
  };

  const refreshAfterWrite = useCallback(
    async (reqMode: StorageMode, reqUrl: string, errorContextText: string) => {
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
        setSessions(refreshed.sessions);
        setDailyRecords(refreshed.daily_records);
        setGameDetails(refreshed.game_details);
        setRules(parseSettingsRowsToRuleConfig(refreshed.settings));
        setSyncNotice(null);
      } catch (err) {
        if (err instanceof ApiError && err.isVersionMismatch) {
          setVersionMismatchError(err.message);
          return;
        }
        if (
          fetchGenerationRef.current !== syncGen ||
          !isCurrentTarget(reqMode, reqUrl)
        ) {
          return;
        }
        setSyncNotice(
          `${errorContextText}の保存は完了しましたが、最新一覧の再取得に失敗しました。通信状況を確認して「再同期」を押してください。`
        );
      }
    },
    [isCurrentTarget]
  );

  const handleFinalizeSession = async (draft: SessionDraft): Promise<void> => {
    if (!storageMode) return;
    if (storageMode === 'gas' && authMode === 'readonly') return;
    const reqMode = storageMode;
    const reqUrl = storageMode === 'gas' ? gasUrl : '';
    const payload = buildSessionSavePayload(draft);

    setWriteBusy(true);
    try {
      if (draft.mode === 'edit') {
        const updated = await updateSessionApi(reqMode, reqUrl, writePasscode, {
          session_id: draft.session_id,
          expected_revision: draft.revision ?? 0,
          memo: draft.memo,
          daily_records: payload.daily_records,
          game_details: payload.game_details,
        });
        if (!isCurrentTarget(reqMode, reqUrl)) return;

        setSessions((prev) =>
          prev.map((s) =>
            s.session_id === draft.session_id
              ? {
                  ...s,
                  memo: draft.memo,
                  revision: updated.revision,
                  updated_at: updated.updated_at,
                }
              : s
          )
        );
        const filteredDaily = payload.daily_records.filter(
          (r) => !(r.game_count === 0 && r.chip_diff === 0)
        );
        setDailyRecords((prev) => [
          ...prev.filter((r) => r.session_id !== draft.session_id),
          ...filteredDaily,
        ]);
        setGameDetails((prev) => [
          ...prev.filter((g) => g.session_id !== draft.session_id),
          ...payload.game_details,
        ]);
        setActiveDraft(null);
        setView('history');
        void refreshAfterWrite(reqMode, reqUrl, '対局データ');
      } else {
        const res = await saveSessionApi(reqMode, reqUrl, writePasscode, payload);
        if (!isCurrentTarget(reqMode, reqUrl)) return;

        if (reqMode === 'gas') {
          clearNewSessionDraft();
        }
        setDraftNotice(
          res.skipped
            ? 'この対局IDはすでに保存済みだったため、重複登録をスキップしました。'
            : null
        );
        setActiveDraft(null);
        setView('top');
        void refreshAfterWrite(reqMode, reqUrl, '対局データ');
      }
    } catch (err) {
      if (err instanceof ApiError && err.isVersionMismatch) {
        setVersionMismatchError(err.message);
        return;
      }
      if (isApiAuthError(err)) {
        handleAuthFailureDowngrade(
          draft.mode === 'edit' ? 'past_edit' : 'new_session',
          err.message
        );
        return;
      }
      throw err;
    } finally {
      setWriteBusy(false);
    }
  };

  const handleDiscardDraft = () => {
    if (activeDraft?.mode === 'edit') {
      setActiveDraft(null);
      setView('history');
    } else {
      if (storageMode === 'gas') {
        clearNewSessionDraft();
      }
      setDraftNotice(null);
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
    if (storageMode === 'gas' && authMode === 'readonly') return;
    setActiveDraft({
      ...activeDraft,
      mode: 'edit',
    });
  };

  const handleBackFromView = () => {
    setActiveDraft(null);
    setView('history');
  };

  const handleDeleteHistorySession = async (sessionId: string) => {
    if (!storageMode) return;
    if (storageMode === 'gas' && authMode === 'readonly') return;
    const reqMode = storageMode;
    const reqUrl = storageMode === 'gas' ? gasUrl : '';

    setWriteBusy(true);
    try {
      await deleteSessionApi(reqMode, reqUrl, writePasscode, sessionId);
      if (!isCurrentTarget(reqMode, reqUrl)) return;

      setSessions((prev) => prev.filter((s) => s.session_id !== sessionId));
      setDailyRecords((prev) => prev.filter((r) => r.session_id !== sessionId));
      setGameDetails((prev) => prev.filter((g) => g.session_id !== sessionId));
      setActiveDraft(null);
      setView('history');
      void refreshAfterWrite(reqMode, reqUrl, '対局データの削除後');
    } catch (err) {
      if (err instanceof ApiError && err.isVersionMismatch) {
        setVersionMismatchError(err.message);
        return;
      }
      if (isApiAuthError(err)) {
        handleAuthFailureDowngrade('past_delete', err.message);
        return;
      }
      throw err;
    } finally {
      setWriteBusy(false);
    }
  };

  const handleRetrySync = async () => {
    if (!storageMode || syncing) return;
    cancelPendingReads();
    const reqMode = storageMode;
    const reqUrl = storageMode === 'gas' ? gasUrl : '';
    const syncGen = ++fetchGenerationRef.current;
    const syncToken = ++syncRequestRef.current;
    const controller = new AbortController();
    readAbortRef.current = controller;

    setSyncing(true);
    try {
      const refreshed = await fetchInitialData(reqMode, reqUrl, controller.signal);
      if (
        fetchGenerationRef.current !== syncGen ||
        !isCurrentTarget(reqMode, reqUrl)
      ) {
        return;
      }
      setPlayers(refreshed.players);
      setSessions(refreshed.sessions);
      setDailyRecords(refreshed.daily_records);
      setGameDetails(refreshed.game_details);
      setRules(parseSettingsRowsToRuleConfig(refreshed.settings));
      setSyncNotice(null);
    } catch (err) {
      if (err instanceof ApiError && err.isAborted) return;
      if (
        fetchGenerationRef.current !== syncGen ||
        !isCurrentTarget(reqMode, reqUrl)
      ) {
        return;
      }
      if (err instanceof ApiError && err.isVersionMismatch) {
        setVersionMismatchError(err.message);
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
        if (readAbortRef.current === controller) {
          readAbortRef.current = null;
        }
      }
    }
  };

  const activePlayerCount = useMemo(
    () => players.filter((p) => p.is_active).length,
    [players]
  );

  const isReadOnly = storageMode === 'gas' && authMode === 'readonly';
  const isLockedTableLayout = view === 'scoreboard' || view === 'history';

  // 同一ブラウザ重複タブガード画面
  if (isTabLocked) {
    return (
      <div className="app-shell items-center justify-center p-4">
        <div className="surface-card w-full max-w-md p-6 text-center shadow-lg">
          <div
            className="w-12 h-12 rounded-full mx-auto flex items-center justify-center"
            style={{
              backgroundColor: 'var(--color-warning-soft)',
              color: 'var(--color-warning)',
            }}
          >
            <AlertTriangle size={24} />
          </div>
          <h1 className="mt-4 text-lg font-bold">
            別のタブでアプリが開かれています
          </h1>
          <p
            className="mt-2 text-sm leading-relaxed"
            style={{ color: 'var(--color-text-secondary)' }}
          >
            データの競合を防ぐため、このタブでの操作を制限しています。元のタブに戻って操作を続けるか、このタブへ操作権を引き継いでください。
          </p>
          <div className="mt-6">
            <button
              type="button"
              className="btn btn-primary w-full"
              onClick={handleTakeOverTab}
            >
              このタブへ操作権を引き継ぐ
            </button>
          </div>
        </div>
      </div>
    );
  }

  // APIバージョン不整合ロックアウト画面
  if (versionMismatchError) {
    return (
      <div className="app-shell items-center justify-center p-4">
        <div className="surface-card w-full max-w-lg p-6 shadow-lg">
          <h1
            className="text-lg font-bold"
            style={{ color: 'var(--color-danger)' }}
          >
            バージョン不整合のため操作を停止しました
          </h1>
          <p
            className="mt-2 text-sm leading-relaxed"
            style={{ color: 'var(--color-text-secondary)' }}
          >
            {versionMismatchError}
          </p>
          <p
            className="mt-2 text-xs leading-relaxed"
            style={{ color: 'var(--color-text-muted)' }}
          >
            GAS側のコードが最新バージョンに更新されているか確認するか、アプリを再読み込みしてください。
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              <RefreshCw size={16} />
              <span>再読み込み</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setVersionMismatchError(null);
                setBootError(null);
                setLoading(false);
                setView('connection');
              }}
            >
              <Settings2 size={16} />
              <span>接続設定を開く</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Write Lock Overlay */}
      {writeBusy && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(26, 27, 25, 0.35)' }}
          aria-live="assertive"
          aria-busy="true"
        >
          <div className="surface-card px-6 py-4 flex items-center gap-3 shadow-xl">
            <RefreshCw
              size={20}
              className="animate-spin"
              style={{ color: 'var(--color-accent)' }}
            />
            <span className="text-sm font-bold">処理中...</span>
          </div>
        </div>
      )}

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
                {storageMode === 'gas'
                  ? authMode === 'readonly'
                    ? 'GAS連携（閲覧専用）'
                    : 'GAS連携'
                  : '体験モード'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {storageMode && view === 'top' && (
              <button
                type="button"
                className="btn btn-ghost px-3 text-xs"
                onClick={() =>
                  void loadData(storageMode, gasUrl, authMode, {
                    autoResumeIfWrite: false,
                  })
                }
                disabled={loading || writeBusy}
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
                    ? void loadData(storageMode, gasUrl, authMode, {
                        autoResumeIfWrite: true,
                      })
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
                initialPasscode={writePasscode}
                currentMode={storageMode}
                currentAuthMode={authMode}
                hasBack={Boolean(storageMode)}
                onBack={() => setView('top')}
                onSaveGas={handleSaveGasConnection}
                onUseDemoMode={handleUseDemoMode}
              />
            )}

            {view === 'top' && storageMode && (
              <TopView
                rules={rules}
                activePlayerCount={activePlayerCount}
                sessionCount={sessions.length}
                storageMode={storageMode}
                authMode={authMode}
                hasResumeDraft={hasMatchingSavedDraft}
                onNavigate={handleTopNavigate}
              />
            )}

            {view === 'rules' && (
              <RuleSettingsView
                initialRules={rules}
                readOnly={isReadOnly}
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
                isReadOnly={isReadOnly}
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
                onViewSession={handleViewHistorySession}
                onBack={() => setView('top')}
              />
            )}
          </>
        )}
      </main>

      {/* トップビュー「成績入力」押下時：下書き再開／破棄確認 */}
      {resumeDraftPromptOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(26, 27, 25, 0.45)' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="resume-draft-title"
        >
          <div className="surface-card w-full max-w-md p-6 shadow-xl">
            <h3 id="resume-draft-title" className="text-lg font-bold">
              未確定の対局データがあります
            </h3>
            <p
              className="mt-3 text-sm leading-relaxed"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              入力途中の対局データ（下書き）が残っています。続きから再開しますか？それとも破棄して新しい対局を始めますか？
            </p>
            <div className="mt-6 flex flex-col sm:flex-row sm:justify-end gap-2.5">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setResumeDraftPromptOpen(false)}
              >
                キャンセル
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDiscardAndStartNewFromPrompt}
              >
                破棄して新規開始
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleResumeDraftFromPrompt}
              >
                再開する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 警告ダイアログ（OKボタンのみ・キャンセル不可） */}
      <ConfirmModal
        open={Boolean(alertDialog)}
        title={alertDialog?.title ?? 'お知らせ'}
        message={alertDialog?.message ?? ''}
        confirmLabel="OK"
        showCancel={false}
        onConfirm={() => setAlertDialog(null)}
        onCancel={() => setAlertDialog(null)}
      />
    </div>
  );
}
