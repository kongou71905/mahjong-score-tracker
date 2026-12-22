import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calculator,
  Check,
  Coins,
  Pencil,
  PlusCircle,
  RotateCcw,
  Save,
  StickyNote,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { usePinchTableScale } from '../hooks/usePinchTableScale';
import { GameDetail, Player, SessionDraft } from '../types/mahjong';
import {
  formatPoint,
  getChipRate,
  getRuleSummaryText,
  getTobiBustedPoint,
  getTobiFlyerPoint,
  getYakitoriPoints,
  normalizeZero,
} from '../utils/mahjongCalc';
import { ChipModal } from './ChipModal';
import { ConfirmModal } from './ConfirmModal';
import { GameScoreModal } from './GameScoreModal';
import { MemoModal } from './MemoModal';
import { SettlementModal } from './SettlementModal';

interface ScoreboardViewProps {
  draft: SessionDraft;
  players: Player[];
  isReadOnly?: boolean;
  onUpdateDraft: (nextDraft: SessionDraft) => void;
  onEnterEditMode: () => void;
  onBackFromView: () => void;
  onFinalizeSession: (draft: SessionDraft) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onDiscardDraft: () => void;
}

export const ScoreboardView: React.FC<ScoreboardViewProps> = ({
  draft,
  players,
  isReadOnly = false,
  onUpdateDraft,
  onEnterEditMode,
  onBackFromView,
  onFinalizeSession,
  onDeleteSession,
  onDiscardDraft,
}) => {
  const [gameModalOpen, setGameModalOpen] = useState(false);
  const [editingGameIdx, setEditingGameIdx] = useState<number | null>(null);
  const [chipModalOpen, setChipModalOpen] = useState(false);
  const [memoModalOpen, setMemoModalOpen] = useState(false);
  const [settlementModalOpen, setSettlementModalOpen] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [confirmDeleteSessionOpen, setConfirmDeleteSessionOpen] =
    useState(false);
  const [addPlayerModalOpen, setAddPlayerModalOpen] = useState(false);
  const [selectedAddPlayerIds, setSelectedAddPlayerIds] = useState<string[]>(
    []
  );
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputGameBtnRef = useRef<HTMLButtonElement>(null);
  const addPlayerBtnRef = useRef<HTMLButtonElement>(null);
  const addPlayerDialogRef = useRef<HTMLDivElement>(null);
  const { tableScale, setTableScale, tableWrapRef } = usePinchTableScale();

  useDialogFocusTrap(
    addPlayerModalOpen,
    addPlayerDialogRef,
    () => {
      setAddPlayerModalOpen(false);
      setSelectedAddPlayerIds([]);
    },
    { fallbackFocusRef: addPlayerBtnRef }
  );

  const isViewMode = draft.mode === 'view';
  const isEditMode = draft.mode === 'edit';
  const hasMemo = draft.memo.trim().length > 0;

  const playerMap = useMemo(
    () => new Map(players.map((p) => [p.player_id, p])),
    [players]
  );

  const participants: Player[] = useMemo(() => {
    return draft.participant_ids.map(
      (id) =>
        playerMap.get(id) ?? {
          player_id: id,
          name: id,
          is_active: true,
          created_at: '',
        }
    );
  }, [draft.participant_ids, playerMap]);

  // 過去データ編集モードで追加可能な有効対局者（#12 案B）
  const addablePlayers: Player[] = useMemo(() => {
    return players.filter(
      (p) => p.is_active && !draft.participant_ids.includes(p.player_id)
    );
  }, [players, draft.participant_ids]);

  const handleToggleAddPlayer = (playerId: string) => {
    setSelectedAddPlayerIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId]
    );
  };

  const handleConfirmAddPlayers = () => {
    if (selectedAddPlayerIds.length === 0) {
      setAddPlayerModalOpen(false);
      return;
    }
    const nextChips = { ...draft.chips };
    selectedAddPlayerIds.forEach((id) => {
      if (nextChips[id] === undefined) {
        nextChips[id] = 0;
      }
    });
    onUpdateDraft({
      ...draft,
      participant_ids: [...draft.participant_ids, ...selectedAddPlayerIds],
      chips: nextChips,
    });
    setSelectedAddPlayerIds([]);
    setAddPlayerModalOpen(false);
  };

  const useTobi = draft.rules.use_tobi === 'true';
  const tobiBustedPt = getTobiBustedPoint(draft.rules);
  const tobiFlyerPt = getTobiFlyerPoint(draft.rules);
  const useYakitori = draft.rules.use_yakitori === 'true';
  const useChip = draft.rules.use_chip === 'true';
  const chipRate = getChipRate(draft.rules);
  const useSettlement = draft.rules.use_settlement === 'true';
  const settlementRate = Number(draft.rules.settlement_rate) || 50;

  // Compute total points per participant
  const totalsByPlayer = useMemo(() => {
    const gSums: Record<string, number> = {};
    const totals: Record<string, number> = {};
    draft.participant_ids.forEach((id) => {
      gSums[id] = 0;
    });
    draft.games.forEach((g) => {
      g.details.forEach((d) => {
        gSums[d.player_id] = normalizeZero(
          (gSums[d.player_id] ?? 0) + d.final_point
        );
      });
    });
    draft.participant_ids.forEach((id) => {
      const chipPt = useChip
        ? normalizeZero((draft.chips[id] ?? 0) * chipRate)
        : 0;
      totals[id] = normalizeZero((gSums[id] ?? 0) + chipPt);
    });
    return totals;
  }, [draft, useChip, chipRate]);

  const handleOpenNewGame = () => {
    if (isViewMode) return;
    setEditingGameIdx(null);
    setGameModalOpen(true);
  };

  const handleOpenEditGame = (idx: number) => {
    if (isViewMode) return;
    setEditingGameIdx(idx);
    setGameModalOpen(true);
  };

  const handleSaveGame = (details: GameDetail[]) => {
    let nextGames = [...draft.games];
    if (editingGameIdx !== null) {
      nextGames[editingGameIdx] = {
        game_number: editingGameIdx + 1,
        details,
      };
    } else {
      nextGames.push({
        game_number: nextGames.length + 1,
        details,
      });
    }
    nextGames = nextGames.map((g, idx) => ({
      game_number: idx + 1,
      details: g.details.map((d) => ({ ...d, game_number: idx + 1 })),
    }));
    onUpdateDraft({
      ...draft,
      games: nextGames,
    });
    setGameModalOpen(false);
    setEditingGameIdx(null);
  };

  const handleDeleteGame = () => {
    if (editingGameIdx === null) return;
    const filtered = draft.games
      .filter((_, idx) => idx !== editingGameIdx)
      .map((g, idx) => ({
        game_number: idx + 1,
        details: g.details.map((d) => ({ ...d, game_number: idx + 1 })),
      }));
    onUpdateDraft({
      ...draft,
      games: filtered,
    });
    setGameModalOpen(false);
    setEditingGameIdx(null);
  };

  const handleSaveChips = (nextChips: Record<string, number>) => {
    onUpdateDraft({
      ...draft,
      chips: nextChips,
    });
    setChipModalOpen(false);
  };

  const handleSaveMemo = (nextMemo: string) => {
    onUpdateDraft({
      ...draft,
      memo: nextMemo,
    });
    setMemoModalOpen(false);
  };

  const handleRequestFinalize = () => {
    const hasAnyChip =
      useChip &&
      Object.values(draft.chips).some((val) => normalizeZero(val) !== 0);
    if (draft.games.length === 0 && !hasAnyChip) {
      setNoticeMessage(
        '保存できる試合またはチップ増減がありません。\n対局を中止する場合は「対局を破棄（トップへ戻る）」を押してください。'
      );
      return;
    }
    setConfirmSaveOpen(true);
  };

  const handleConfirmFinalize = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onFinalizeSession(draft);
      setConfirmSaveOpen(false);
    } catch (err) {
      setConfirmSaveOpen(false);
      // AUTH_FAILED / WRITE_PASSCODE_NOT_CONFIGURED は App 側で通知・遷移処理済みの場合もある
      const message =
        err instanceof Error
          ? err.message
          : '保存に失敗しました。通信状況を確認して再度お試しください。';
      setNoticeMessage(message);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteSession = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onDeleteSession(draft.session_id);
      setConfirmDeleteSessionOpen(false);
    } catch (err) {
      setConfirmDeleteSessionOpen(false);
      setNoticeMessage(
        err instanceof Error ? err.message : '対局データの削除に失敗しました。'
      );
    } finally {
      setSaving(false);
    }
  };

  const gameTypeLabel = draft.rules.game_type === 'hanchan' ? '半荘' : '東風';
  const sessionTitle = `${gameTypeLabel}第${draft.games.length}戦`;

  const pointClass = (val: number) =>
    val > 0 ? 'point-pos' : val < 0 ? 'point-neg' : 'point-zero';

  return (
    <div className="flex-1 flex flex-col gap-3 min-h-0">
      {/* Top Info & Discard Bar */}
      <div className="surface-card px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="text-lg font-bold tabular-nums">{sessionTitle}</h2>
            <span
              className="text-xs font-semibold tabular-nums"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              {draft.date}
            </span>
            {isEditMode && (
              <span
                className="text-xs font-bold"
                style={{ color: 'var(--color-warning)' }}
              >
                · 過去データ編集モード
              </span>
            )}
            {isViewMode && (
              <span
                className="text-xs font-bold"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                · 閲覧モード
              </span>
            )}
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
          <p
            className="text-xs truncate mt-0.5"
            style={{ color: 'var(--color-text-muted)' }}
          >
            {getRuleSummaryText(draft.rules)}
          </p>
        </div>

        {isViewMode ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onBackFromView}
          >
            <ArrowLeft size={16} />
            <span>過去データへ戻る</span>
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {isEditMode && (
              <button
                type="button"
                className="btn btn-danger text-xs px-3"
                onClick={() => setConfirmDeleteSessionOpen(true)}
                disabled={saving}
              >
                <Trash2 size={14} />
                <span>削除</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost text-xs px-3"
              style={{ color: 'var(--color-danger)' }}
              onClick={() => setConfirmDiscardOpen(true)}
              disabled={saving}
            >
              <RotateCcw size={14} />
              <span>
                {isEditMode
                  ? '編集を破棄して戻る'
                  : '対局を破棄（トップへ戻る）'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Sticky Scoreboard Table */}
      <div
        ref={tableWrapRef}
        className="sticky-table-wrap scoreboard-pinch-wrap"
      >
        <table
          className={`score-table scoreboard-table ${
            participants.length > 4 ? 'score-table-scrollable' : ''
          }`}
          style={{ '--sb-scale': tableScale } as React.CSSProperties}
        >
          <colgroup>
            <col style={{ width: 'var(--sticky-col-w)' }} />
            {participants.map((p) => (
              <col
                key={p.player_id}
                style={
                  participants.length > 4
                    ? { width: 'var(--player-col-w)' }
                    : undefined
                }
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="sticky-col">試合</th>
              {participants.map((p) => (
                <th key={p.player_id}>
                  <span className="block truncate w-full">{p.name}</span>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {draft.games.length === 0 ? (
              <tr>
                <td
                  colSpan={participants.length + 1}
                  className="py-12 text-sm"
                  style={{ color: 'var(--color-text-muted)' }}
                >
                  {isViewMode
                    ? '試合データはありません（チップのみの記録です）。'
                    : 'まだ試合が入力されていません。下の「入力」ボタンから第1戦を追加してください。'}
                </td>
              </tr>
            ) : (
              draft.games.map((game, idx) => {
                const detailMap = new Map(
                  game.details.map((d) => [d.player_id, d])
                );
                const yakitoriCount = useYakitori
                  ? game.details.filter((item) => item.is_yakitori).length
                  : 0;
                const { penalty: yakitoriPenalty, bonus: yakitoriBonus } =
                  useYakitori
                    ? getYakitoriPoints(yakitoriCount)
                    : { penalty: 0, bonus: 0 };

                return (
                  <tr
                    key={game.game_number}
                    onClick={
                      isViewMode ? undefined : () => handleOpenEditGame(idx)
                    }
                    className={
                      isViewMode
                        ? ''
                        : 'cursor-pointer hover:bg-[#faf9f5] transition-colors'
                    }
                  >
                    <th className="sticky-col">
                      {isViewMode ? (
                        <span className="tabular-nums">第{idx + 1}戦</span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenEditGame(idx);
                          }}
                          className="w-full text-center cursor-pointer rounded hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] tabular-nums"
                          aria-label={`第${idx + 1}戦を編集`}
                        >
                          第{idx + 1}戦
                        </button>
                      )}
                    </th>
                    {participants.map((p) => {
                      const d = detailMap.get(p.player_id);
                      if (!d) {
                        return (
                          <td
                            key={p.player_id}
                            style={{ color: 'var(--color-text-muted)' }}
                          >
                            ー
                          </td>
                        );
                      }
                      const yakitoriPt =
                        useYakitori && yakitoriCount >= 1 && yakitoriCount <= 3
                          ? d.is_yakitori
                            ? yakitoriPenalty
                            : yakitoriBonus
                          : 0;
                      const hasBadges =
                        (useTobi && (d.tobi_count > 0 || d.is_tobi)) ||
                        (useYakitori && (d.is_yakitori || yakitoriPt > 0));
                      const rankBg =
                        d.rank === 1
                          ? '#fef9c3'
                          : d.rank === 4
                            ? '#dbeafe'
                            : undefined;
                      return (
                        <td
                          key={p.player_id}
                          style={
                            rankBg ? { backgroundColor: rankBg } : undefined
                          }
                        >
                          <div
                            className={`sb-cell-point font-bold tabular-nums ${pointClass(
                              d.final_point
                            )}`}
                          >
                            {formatPoint(d.final_point)}
                          </div>
                          {hasBadges && (
                            <div className="sb-cell-meta flex flex-wrap items-center justify-center tabular-nums">
                              {useTobi && d.tobi_count > 0 && (
                                <span
                                  className="sb-badge"
                                  style={{
                                    backgroundColor: 'var(--color-accent-soft)',
                                    borderColor: '#bbf7d0',
                                    color: 'var(--color-positive)',
                                  }}
                                  title={`飛ばした人数: ${d.tobi_count}人`}
                                >
                                  <span>飛</span>
                                  <span>
                                    {formatPoint(tobiFlyerPt * d.tobi_count)}
                                  </span>
                                </span>
                              )}
                              {useTobi && d.is_tobi && (
                                <span
                                  className="sb-badge"
                                  style={{
                                    backgroundColor: 'var(--color-danger-soft)',
                                    borderColor: '#fecaca',
                                    color: 'var(--color-negative)',
                                  }}
                                  title="飛ばされた"
                                >
                                  <span>飛</span>
                                  <span>{tobiBustedPt}</span>
                                </span>
                              )}
                              {useYakitori && d.is_yakitori && (
                                <span
                                  className="sb-badge"
                                  style={{
                                    backgroundColor: 'var(--color-danger-soft)',
                                    borderColor: '#fecaca',
                                    color: 'var(--color-negative)',
                                  }}
                                  title="焼き鳥"
                                >
                                  <span>鳥</span>
                                  <span>{formatPoint(yakitoriPt)}</span>
                                </span>
                              )}
                              {useYakitori &&
                                !d.is_yakitori &&
                                yakitoriPt > 0 && (
                                  <span
                                    className="sb-badge"
                                    style={{
                                      backgroundColor:
                                        'var(--color-accent-soft)',
                                      borderColor: '#bbf7d0',
                                      color: 'var(--color-positive)',
                                    }}
                                    title="焼き鳥受取"
                                  >
                                    <span>鳥</span>
                                    <span>{formatPoint(yakitoriPt)}</span>
                                  </span>
                                )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>

          <tfoot>
            {useChip && (
              <tr className="chip-row">
                <th className="sticky-col">チップ</th>
                {participants.map((p) => {
                  const diff = normalizeZero(draft.chips[p.player_id] ?? 0);
                  const chipPt = normalizeZero(diff * chipRate);
                  return (
                    <td
                      key={p.player_id}
                      className={`text-sm tabular-nums ${pointClass(chipPt)}`}
                    >
                      {formatPoint(chipPt)}
                    </td>
                  );
                })}
              </tr>
            )}
            <tr>
              <th className="sticky-col">成績</th>
              {participants.map((p) => {
                const total = totalsByPlayer[p.player_id] ?? 0;
                return (
                  <td
                    key={p.player_id}
                    className={`text-base tabular-nums ${pointClass(total)}`}
                  >
                    {formatPoint(total)}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Bottom Action Bar */}
      <div className="surface-card p-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        {isViewMode ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {useSettlement && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSettlementModalOpen(true)}
                >
                  <Calculator size={18} />
                  <span>精算</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                style={
                  hasMemo
                    ? {
                        backgroundColor: 'var(--color-warning-soft)',
                        borderColor: '#eab308',
                        color: 'var(--color-warning)',
                      }
                    : undefined
                }
                onClick={() => setMemoModalOpen(true)}
              >
                <StickyNote size={18} />
                <span>メモ</span>
              </button>
            </div>
            <button
              type="button"
              className="btn btn-primary min-w-[120px]"
              disabled={isReadOnly}
              onClick={onEnterEditMode}
            >
              <Pencil size={18} />
              <span>編集</span>
            </button>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                ref={inputGameBtnRef}
                type="button"
                className="btn btn-primary"
                onClick={handleOpenNewGame}
                disabled={saving}
              >
                <PlusCircle size={18} />
                <span>入力</span>
              </button>

              {useChip && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setChipModalOpen(true)}
                  disabled={saving}
                >
                  <Coins size={18} />
                  <span>チップ</span>
                </button>
              )}

              {useSettlement && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSettlementModalOpen(true)}
                  disabled={saving}
                >
                  <Calculator size={18} />
                  <span>精算</span>
                </button>
              )}

              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                style={
                  hasMemo
                    ? {
                        backgroundColor: 'var(--color-warning-soft)',
                        borderColor: '#eab308',
                        color: 'var(--color-warning)',
                      }
                    : undefined
                }
                onClick={() => setMemoModalOpen(true)}
              >
                <StickyNote size={18} />
                <span>メモ</span>
              </button>

              {isEditMode && addablePlayers.length > 0 && (
                <button
                  ref={addPlayerBtnRef}
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving}
                  onClick={() => {
                    setSelectedAddPlayerIds([]);
                    setAddPlayerModalOpen(true);
                  }}
                >
                  <UserPlus size={18} />
                  <span>参加者を追加</span>
                </button>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary min-w-[120px]"
              style={{
                backgroundColor: '#1e293b',
              }}
              onClick={handleRequestFinalize}
              disabled={saving}
            >
              <Save size={18} />
              <span>
                {saving ? '保存中...' : isEditMode ? '更新保存' : '終了'}
              </span>
            </button>
          </>
        )}
      </div>

      {/* Modals */}
      {gameModalOpen && (
        <GameScoreModal
          key={`${editingGameIdx ?? 'new'}-${draft.games.length}`}
          open={gameModalOpen}
          sessionId={draft.session_id}
          gameNumber={
            editingGameIdx !== null
              ? editingGameIdx + 1
              : draft.games.length + 1
          }
          participants={participants}
          rules={draft.rules}
          initialGame={
            editingGameIdx !== null ? draft.games[editingGameIdx] : null
          }
          onSave={handleSaveGame}
          onDelete={editingGameIdx !== null ? handleDeleteGame : undefined}
          fallbackFocusRef={inputGameBtnRef}
          onClose={() => {
            setGameModalOpen(false);
            setEditingGameIdx(null);
          }}
        />
      )}

      {chipModalOpen && (
        <ChipModal
          key={`chip-${draft.session_id}-${JSON.stringify(draft.chips)}`}
          open={chipModalOpen}
          participants={participants}
          initialChips={draft.chips}
          chipRate={chipRate}
          onSave={handleSaveChips}
          onClose={() => setChipModalOpen(false)}
        />
      )}

      {settlementModalOpen && (
        <SettlementModal
          open={settlementModalOpen}
          participants={participants}
          totalsByPlayer={totalsByPlayer}
          rate={settlementRate}
          onClose={() => setSettlementModalOpen(false)}
        />
      )}

      <MemoModal
        open={memoModalOpen}
        value={draft.memo}
        readOnly={isViewMode}
        onSave={handleSaveMemo}
        onClose={() => setMemoModalOpen(false)}
      />

      <ConfirmModal
        open={confirmSaveOpen}
        title={draft.mode === 'edit' ? '編集内容を更新' : '対局を終了して保存'}
        message={
          draft.mode === 'edit'
            ? `この対局（全${draft.games.length}戦）の変更内容を保存しますか？`
            : `全${draft.games.length}戦の成績を保存して対局を終了しますか？`
        }
        confirmLabel={
          saving
            ? '保存中...'
            : draft.mode === 'edit'
              ? '更新する'
              : '保存して終了'
        }
        onConfirm={handleConfirmFinalize}
        onCancel={() => {
          if (!saving) setConfirmSaveOpen(false);
        }}
      />

      <ConfirmModal
        open={confirmDiscardOpen}
        title={draft.mode === 'edit' ? '編集内容を破棄' : '対局を破棄'}
        message={
          draft.mode === 'edit'
            ? '編集中の変更内容を破棄して過去データへ戻りますか？保存済みのデータは変更されません。'
            : '入力中の成績を保存せずに破棄してトップ画面へ戻りますか？この操作は取り消せません。'
        }
        confirmLabel="破棄して戻る"
        confirmTone="danger"
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          onDiscardDraft();
        }}
        onCancel={() => setConfirmDiscardOpen(false)}
      />

      <ConfirmModal
        open={confirmDeleteSessionOpen}
        title="対局データを削除"
        message={`${draft.date} のこの対局データを削除しますか？\n関連する試合詳細もすべて削除されます。この操作は取り消せません。`}
        confirmLabel={saving ? '削除中...' : '削除する'}
        confirmTone="danger"
        onConfirm={handleConfirmDeleteSession}
        onCancel={() => {
          if (!saving) setConfirmDeleteSessionOpen(false);
        }}
      />

      {addPlayerModalOpen && (
        <div
          ref={addPlayerDialogRef}
          tabIndex={-1}
          className="fixed inset-0 z-40 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(26, 27, 25, 0.5)' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-player-modal-title"
        >
          <div className="surface-card w-full max-w-md max-h-[85dvh] flex flex-col overflow-hidden shadow-2xl">
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <h3 id="add-player-modal-title" className="text-lg font-bold">
                参加者を追加
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="閉じる"
                onClick={() => {
                  setAddPlayerModalOpen(false);
                  setSelectedAddPlayerIds([]);
                }}
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-3">
              <p
                className="text-xs leading-relaxed"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                登録済みの有効な対局者をこの対局の編集画面に追加します。追加した対局者が0戦・チップ0枚のまま保存された場合は記録対象外となります。
              </p>
              <div className="flex flex-col gap-2">
                {addablePlayers.map((p) => {
                  const selected = selectedAddPlayerIds.includes(p.player_id);
                  return (
                    <button
                      key={p.player_id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleToggleAddPlayer(p.player_id)}
                      className="px-3.5 py-2.5 rounded-xl border text-left text-sm font-semibold flex items-center justify-between gap-2 cursor-pointer"
                      style={{
                        minHeight: '44px',
                        backgroundColor: selected
                          ? 'var(--color-accent-soft)'
                          : 'var(--color-surface)',
                        borderColor: selected
                          ? 'var(--color-accent)'
                          : 'var(--color-border-strong)',
                        color: selected
                          ? 'var(--color-accent)'
                          : 'var(--color-text)',
                      }}
                    >
                      <span className="truncate">{p.name}</span>
                      {selected && <Check size={16} />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className="px-5 py-3.5 border-t flex items-center justify-end gap-2.5 shrink-0"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setAddPlayerModalOpen(false);
                  setSelectedAddPlayerIds([]);
                }}
              >
                キャンセル
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={selectedAddPlayerIds.length === 0}
                onClick={handleConfirmAddPlayers}
              >
                追加する（{selectedAddPlayerIds.length}名）
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(noticeMessage)}
        title="お知らせ"
        message={noticeMessage ?? ''}
        confirmLabel="OK"
        showCancel={false}
        onConfirm={() => setNoticeMessage(null)}
        onCancel={() => setNoticeMessage(null)}
      />
    </div>
  );
};
