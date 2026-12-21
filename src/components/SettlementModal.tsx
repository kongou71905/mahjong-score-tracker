import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { Player } from '../types/mahjong';
import { formatNumber, formatPoint, normalizeZero } from '../utils/mahjongCalc';

interface SettlementModalProps {
  open: boolean;
  participants: Player[];
  totalsByPlayer: Record<string, number>;
  rate: number;
  onClose: () => void;
}

function formatBigIntSigned(value: bigint): string {
  if (value === 0n) return '0';
  const abs = value < 0n ? -value : value;
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return value > 0n ? `+${formatted}` : `-${formatted}`;
}

export const SettlementModal: React.FC<SettlementModalProps> = ({
  open,
  participants,
  totalsByPlayer,
  rate,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap(open, dialogRef, onClose);

  if (!open) return null;

  const isRateValid = Number.isSafeInteger(rate) && rate > 0;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(26, 27, 25, 0.5)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settlement-modal-title"
    >
      <div className="surface-card w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <div>
            <h3 id="settlement-modal-title" className="text-lg font-bold">
              精算
            </h3>
            <p
              className="text-xs tabular-nums"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              レート: 1pt = {isRateValid ? formatNumber(rate) : '不正な設定値'}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="閉じる"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div
          className="flex-1 min-h-0 overflow-y-auto divide-y"
          style={{ borderColor: 'var(--color-border)' }}
        >
          {participants.map((p) => {
            const pt = normalizeZero(totalsByPlayer[p.player_id] ?? 0);
            const canCalculate = isRateValid && Number.isSafeInteger(pt);
            const settled = canCalculate ? BigInt(pt) * BigInt(rate) : null;
            return (
              <div
                key={p.player_id}
                className="px-5 py-3.5 flex items-center justify-between gap-4"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <span className="font-bold text-sm truncate">{p.name}</span>
                <div className="text-right tabular-nums shrink-0">
                  {settled !== null ? (
                    <>
                      <div
                        className="text-base font-bold"
                        style={{
                          color:
                            settled > 0n
                              ? 'var(--color-positive)'
                              : settled < 0n
                                ? 'var(--color-negative)'
                                : 'var(--color-text-secondary)',
                        }}
                      >
                        {formatBigIntSigned(settled)}
                      </div>
                      <div
                        className="text-xs"
                        style={{ color: 'var(--color-text-muted)' }}
                      >
                        {formatPoint(pt)} pt
                      </div>
                    </>
                  ) : (
                    <>
                      <div
                        className="text-sm font-bold"
                        style={{ color: 'var(--color-danger)' }}
                      >
                        計算不可
                      </div>
                      <div
                        className="text-xs"
                        style={{ color: 'var(--color-text-muted)' }}
                      >
                        {!isRateValid
                          ? '精算係数が不正です'
                          : '数値が安全範囲外または整数ではありません'}
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div
          className="px-5 py-3.5 border-t flex justify-end shrink-0"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <button type="button" className="btn btn-primary" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
