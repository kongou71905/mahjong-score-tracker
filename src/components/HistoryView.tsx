import React, { useMemo, useRef, useState } from 'react';
import { BarChart3, Calendar, X } from 'lucide-react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { usePinchTableScale } from '../hooks/usePinchTableScale';
import {
  DailyRecord,
  DraftGame,
  GameDetail,
  Player,
  SessionDraft,
  SessionRecord,
  WINDS,
} from '../types/mahjong';
import {
  formatPoint,
  normalizeZero,
  sessionToRuleConfig,
} from '../utils/mahjongCalc';

interface HistoryViewProps {
  players: Player[];
  sessions: SessionRecord[];
  dailyRecords: DailyRecord[];
  gameDetails: GameDetail[];
  onViewSession: (draft: SessionDraft) => void;
  onBack: () => void;
}

interface SessionRowGroup {
  session_id: string;
  date: string;
  created_at: string;
  recordsByPlayer: Map<string, DailyRecord>;
  gameCount: number;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  players,
  sessions,
  dailyRecords,
  gameDetails,
  onViewSession,
  onBack,
}) => {
  const [selectedPeriod, setSelectedPeriod] = useState<string>('ALL');
  const [showDetailedSummary, setShowDetailedSummary] = useState<boolean>(false);
  const [periodModalOpen, setPeriodModalOpen] = useState(false);
  const periodDialogRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap(periodModalOpen, periodDialogRef, () =>
    setPeriodModalOpen(false)
  );
  const { tableScale, setTableScale, tableWrapRef } = usePinchTableScale();

  const sessionMap = useMemo(
    () => new Map(sessions.map((s) => [s.session_id, s])),
    [sessions]
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    sessions.forEach((s) => {
      if (s.date && s.date.length >= 4) {
        years.add(s.date.slice(0, 4));
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [sessions]);

  // Filter sessions, records, and details by selected period
  const { filteredSessions, filteredDaily, filteredGames } = useMemo(() => {
    if (selectedPeriod === 'ALL') {
      return {
        filteredSessions: sessions,
        filteredDaily: dailyRecords,
        filteredGames: gameDetails,
      };
    }
    const matchedSessions = sessions.filter((s) =>
      s.date.startsWith(selectedPeriod)
    );
    const idSet = new Set(matchedSessions.map((s) => s.session_id));
    return {
      filteredSessions: matchedSessions,
      filteredDaily: dailyRecords.filter((r) => idSet.has(r.session_id)),
      filteredGames: gameDetails.filter((g) => idSet.has(g.session_id)),
    };
  }, [sessions, dailyRecords, gameDetails, selectedPeriod]);

  // Columns: all active players + deleted players who have records in the selected period
  const visibleColumns: Player[] = useMemo(() => {
    const periodPlayerIds = new Set<string>();
    filteredDaily.forEach((r) => periodPlayerIds.add(r.player_id));
    filteredGames.forEach((g) => periodPlayerIds.add(g.player_id));

    const cols: Player[] = [];
    const seen = new Set<string>();

    for (const p of players) {
      if (p.is_active || periodPlayerIds.has(p.player_id)) {
        cols.push(p);
        seen.add(p.player_id);
      }
    }
    // Fallback for any orphaned IDs in records
    filteredDaily.forEach((r) => {
      if (!seen.has(r.player_id)) {
        seen.add(r.player_id);
        cols.push({
          player_id: r.player_id,
          name: r.player_id,
          is_active: false,
          created_at: '',
        });
      }
    });
    return cols;
  }, [players, filteredDaily, filteredGames]);

  // Group rows by session_id (sorted by date asc, then created_at asc)
  const sessionRows: SessionRowGroup[] = useMemo(() => {
    const recsBySession = new Map<string, DailyRecord[]>();
    filteredDaily.forEach((r) => {
      const list = recsBySession.get(r.session_id) ?? [];
      list.push(r);
      recsBySession.set(r.session_id, list);
    });

    const gameNumMap = new Map<string, Set<number>>();
    filteredGames.forEach((g) => {
      const set = gameNumMap.get(g.session_id) ?? new Set<number>();
      set.add(g.game_number);
      gameNumMap.set(g.session_id, set);
    });

    const groups: SessionRowGroup[] = filteredSessions.map((s) => {
      const recs = recsBySession.get(s.session_id) ?? [];
      return {
        session_id: s.session_id,
        date: s.date,
        created_at: s.created_at ?? '',
        recordsByPlayer: new Map(recs.map((r) => [r.player_id, r])),
        gameCount: gameNumMap.get(s.session_id)?.size ?? 0,
      };
    });

    return groups.sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      const createdCmp = a.created_at.localeCompare(b.created_at);
      if (createdCmp !== 0) return createdCmp;
      return a.session_id.localeCompare(b.session_id);
    });
  }, [filteredSessions, filteredDaily, filteredGames]);

  // Summary metrics per player column
  const summaryByPlayer = useMemo(() => {
    const totalPoints: Record<string, number> = {};
    const gameCounts: Record<string, number> = {};
    const rankSum: Record<string, number> = {};
    const rankCounts: Record<string, [number, number, number, number]> = {};

    filteredDaily.forEach((r) => {
      totalPoints[r.player_id] = normalizeZero(
        (totalPoints[r.player_id] ?? 0) + r.total_point
      );
    });
    filteredGames.forEach((g) => {
      gameCounts[g.player_id] = (gameCounts[g.player_id] ?? 0) + 1;
      rankSum[g.player_id] = (rankSum[g.player_id] ?? 0) + g.rank;
      if (!rankCounts[g.player_id]) {
        rankCounts[g.player_id] = [0, 0, 0, 0];
      }
      if (g.rank >= 1 && g.rank <= 4) {
        rankCounts[g.player_id][g.rank - 1] += 1;
      }
    });

    const avgRank: Record<string, string> = {};
    const rankRates: Record<string, [string, string, string, string]> = {};

    visibleColumns.forEach((p) => {
      const count = gameCounts[p.player_id] ?? 0;
      avgRank[p.player_id] =
        count > 0 ? (rankSum[p.player_id] / count).toFixed(2) : 'ー';
      if (count > 0) {
        const rc = rankCounts[p.player_id] ?? [0, 0, 0, 0];
        rankRates[p.player_id] = [
          `${((rc[0] / count) * 100).toFixed(1)}%`,
          `${((rc[1] / count) * 100).toFixed(1)}%`,
          `${((rc[2] / count) * 100).toFixed(1)}%`,
          `${((rc[3] / count) * 100).toFixed(1)}%`,
        ];
      } else {
        rankRates[p.player_id] = ['ー', 'ー', 'ー', 'ー'];
      }
    });

    return { totalPoints, gameCounts, avgRank, rankRates };
  }, [filteredDaily, filteredGames, visibleColumns]);

  const handleOpenSessionView = (row: SessionRowGroup) => {
    const session = sessionMap.get(row.session_id);
    const recs = dailyRecords.filter((r) => r.session_id === row.session_id);
    const details = gameDetails.filter((g) => g.session_id === row.session_id);
    const appliedRules = sessionToRuleConfig(session);

    const idSet = new Set<string>();
    recs.forEach((r) => idSet.add(r.player_id));
    details.forEach((g) => idSet.add(g.player_id));

    const orderedIds: string[] = [];
    players.forEach((p) => {
      if (idSet.has(p.player_id)) {
        orderedIds.push(p.player_id);
        idSet.delete(p.player_id);
      }
    });
    idSet.forEach((id) => orderedIds.push(id));

    const chips: Record<string, number> = {};
    orderedIds.forEach((id) => {
      chips[id] = 0;
    });
    recs.forEach((r) => {
      chips[r.player_id] = r.chip_diff;
    });

    const gameMap = new Map<number, GameDetail[]>();
    for (const g of details) {
      const list = gameMap.get(g.game_number) ?? [];
      list.push(g);
      gameMap.set(g.game_number, list);
    }

    const draftGames: DraftGame[] = Array.from(gameMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, list], idx) => ({
        game_number: idx + 1,
        details: [...list]
          .sort((a, b) => WINDS.indexOf(a.wind) - WINDS.indexOf(b.wind))
          .map((d) => ({
            ...d,
            game_number: idx + 1,
          })),
      }));

    onViewSession({
      mode: 'view',
      session_id: row.session_id,
      date: session?.date ?? row.date,
      memo: session?.memo ?? '',
      participant_ids: orderedIds,
      rules: appliedRules,
      games: draftGames,
      chips,
      revision: session?.revision ?? 1,
      created_at: session?.created_at,
      updated_at: session?.updated_at,
    });
  };

  const pointClass = (val: number) =>
    val > 0 ? 'point-pos' : val < 0 ? 'point-neg' : 'point-zero';

  return (
    <div className="flex-1 flex flex-col gap-3 min-h-0">
      {/* Toolbar */}
      <div className="surface-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h2 className="text-lg font-bold">過去データ</h2>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <p
              className="text-xs tabular-nums"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              {selectedPeriod === 'ALL' ? '全期間' : `${selectedPeriod}年`} ·{' '}
              {sessionRows.length} 対局（行をタップで成績表示）
            </p>
            {tableScale < 1 && (
              <button
                type="button"
                onClick={() => setTableScale(1)}
                className="text-xs font-bold underline cursor-pointer tabular-nums"
                style={{ color: 'var(--color-accent)' }}
              >
                {Math.round(tableScale * 100)}%（100%に戻す）
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            aria-pressed={showDetailedSummary}
            style={
              showDetailedSummary
                ? {
                    backgroundColor: 'var(--color-accent-soft)',
                    borderColor: 'var(--color-accent)',
                    color: 'var(--color-accent)',
                  }
                : undefined
            }
            onClick={() => setShowDetailedSummary((prev) => !prev)}
          >
            <BarChart3 size={16} />
            <span>{showDetailedSummary ? '詳細を閉じる' : '詳細指標'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setPeriodModalOpen(true)}
          >
            <Calendar size={16} />
            <span>
              期間: {selectedPeriod === 'ALL' ? '全期間' : `${selectedPeriod}年`}
            </span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            戻る
          </button>
        </div>
      </div>

      {/* Scrollable Sticky History Table */}
      <div
        ref={tableWrapRef}
        className="sticky-table-wrap scoreboard-pinch-wrap"
      >
        {visibleColumns.length === 0 ? (
          <div
            className="p-12 text-center text-sm"
            style={{ color: 'var(--color-text-muted)' }}
          >
            表示できる対局者データがありません。
          </div>
        ) : (
          <table
            className={`score-table history-table ${
              visibleColumns.length > 4 ? 'score-table-scrollable' : ''
            }`}
            style={{ '--sb-scale': tableScale } as React.CSSProperties}
          >
            <colgroup>
              <col style={{ width: 'var(--sticky-col-w)' }} />
              {visibleColumns.map((p) => (
                <col
                  key={p.player_id}
                  style={
                    visibleColumns.length > 4
                      ? { width: 'var(--player-col-w)' }
                      : undefined
                  }
                />
              ))}
            </colgroup>
            <thead>
              <tr className="header-names">
                <th className="sticky-col">日付</th>
                {visibleColumns.map((p) => (
                  <th key={p.player_id}>
                    <span className="block truncate w-full">{p.name}</span>
                  </th>
                ))}
              </tr>
              <tr className="summary-row-1">
                <th className="sticky-col">合計</th>
                {visibleColumns.map((p) => {
                  const pt = summaryByPlayer.totalPoints[p.player_id] ?? 0;
                  return (
                    <td
                      key={p.player_id}
                      className={`font-bold tabular-nums ${pointClass(pt)}`}
                    >
                      {formatPoint(pt)}
                    </td>
                  );
                })}
              </tr>
              <tr
                className={`summary-row-2 ${
                  showDetailedSummary ? '' : 'summary-row-last'
                }`}
              >
                <th className="sticky-col">平均順位</th>
                {visibleColumns.map((p) => (
                  <td
                    key={p.player_id}
                    className="tabular-nums"
                    style={{ color: 'var(--color-text-secondary)' }}
                  >
                    {summaryByPlayer.avgRank[p.player_id]}
                  </td>
                ))}
              </tr>
              {showDetailedSummary && (
                <>
                  <tr className="summary-detail-row summary-detail-1">
                    <th className="sticky-col">試合数</th>
                    {visibleColumns.map((p) => (
                      <td
                        key={p.player_id}
                        className="tabular-nums"
                        style={{ color: 'var(--color-text-secondary)' }}
                      >
                        {summaryByPlayer.gameCounts[p.player_id] ?? 0}
                      </td>
                    ))}
                  </tr>
                  {([0, 1, 2, 3] as const).map((rankIdx) => (
                    <tr
                      key={rankIdx}
                      className={`summary-detail-row summary-detail-${rankIdx + 2} ${
                        rankIdx === 3 ? 'summary-row-last' : ''
                      }`}
                    >
                      <th className="sticky-col">{rankIdx + 1}位率</th>
                      {visibleColumns.map((p) => (
                        <td
                          key={p.player_id}
                          className="tabular-nums"
                          style={{ color: 'var(--color-text-secondary)' }}
                        >
                          {summaryByPlayer.rankRates[p.player_id][rankIdx]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </>
              )}
            </thead>

            <tbody>
              {sessionRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={Math.max(visibleColumns.length + 1, 2)}
                    className="py-12 text-sm"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    該当期間の対局データがありません。
                  </td>
                </tr>
              ) : (
                sessionRows.map((row) => (
                  <tr
                    key={row.session_id}
                    onClick={() => handleOpenSessionView(row)}
                    className="cursor-pointer hover:bg-[#faf9f5] transition-colors"
                  >
                    <th className="sticky-col">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenSessionView(row);
                        }}
                        className="w-full text-left cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
                        aria-label={`${row.date}（${row.gameCount}戦）の詳細を表示`}
                      >
                        <div className="tabular-nums history-date-label font-bold whitespace-nowrap">
                          {row.date}
                        </div>
                        <div
                          className="history-count-label font-normal tabular-nums"
                          style={{ color: 'var(--color-text-muted)' }}
                        >
                          {row.gameCount}戦
                        </div>
                      </button>
                    </th>
                    {visibleColumns.map((p) => {
                      const rec = row.recordsByPlayer.get(p.player_id);
                      if (!rec) {
                        return (
                          <td
                            key={p.player_id}
                            style={{ color: 'var(--color-text-muted)' }}
                          >
                            ー
                          </td>
                        );
                      }
                      return (
                        <td
                          key={p.player_id}
                          className={`history-cell-point font-bold tabular-nums ${pointClass(
                            rec.total_point
                          )}`}
                        >
                          {formatPoint(rec.total_point)}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Period Filter Modal */}
      {periodModalOpen && (
        <div
          ref={periodDialogRef}
          tabIndex={-1}
          className="fixed inset-0 z-40 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(26, 27, 25, 0.5)' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="period-modal-title"
        >
          <div className="surface-card w-full max-w-sm overflow-hidden shadow-2xl">
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <h3 id="period-modal-title" className="text-base font-bold">
                集計期間の選択
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="閉じる"
                onClick={() => setPeriodModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedPeriod('ALL');
                  setPeriodModalOpen(false);
                }}
                className="btn w-full justify-between"
                style={{
                  backgroundColor:
                    selectedPeriod === 'ALL'
                      ? 'var(--color-accent-soft)'
                      : 'var(--color-surface)',
                  borderColor:
                    selectedPeriod === 'ALL'
                      ? 'var(--color-accent)'
                      : 'var(--color-border-strong)',
                  color:
                    selectedPeriod === 'ALL'
                      ? 'var(--color-accent)'
                      : 'var(--color-text)',
                }}
              >
                <span>全期間</span>
              </button>
              {availableYears.map((year) => (
                <button
                  key={year}
                  type="button"
                  onClick={() => {
                    setSelectedPeriod(year);
                    setPeriodModalOpen(false);
                  }}
                  className="btn w-full justify-between tabular-nums"
                  style={{
                    backgroundColor:
                      selectedPeriod === year
                        ? 'var(--color-accent-soft)'
                        : 'var(--color-surface)',
                    borderColor:
                      selectedPeriod === year
                        ? 'var(--color-accent)'
                        : 'var(--color-border-strong)',
                    color:
                      selectedPeriod === year
                        ? 'var(--color-accent)'
                        : 'var(--color-text)',
                  }}
                >
                  <span>{year}年</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
