import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';

const LS_ACTIVE_TAB_LOCK = 'mj_active_tab_lock';
const CHANNEL_NAME = 'mj_mahjong_tab_lock';

export type TabLockState = 'checking' | 'active' | 'locked';

interface LockRecord {
  tabId: string;
  updatedAt: number;
}

type LockMessage =
  | { type: 'heartbeat'; tabId: string; updatedAt: number }
  | { type: 'takeover'; tabId: string; updatedAt: number }
  | { type: 'release'; tabId: string };

function generateTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readLockRecord(): LockRecord | null {
  try {
    const raw = localStorage.getItem(LS_ACTIVE_TAB_LOCK);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LockRecord>;
    if (
      typeof parsed.tabId === 'string' &&
      parsed.tabId.trim() !== '' &&
      typeof parsed.updatedAt === 'number' &&
      Number.isFinite(parsed.updatedAt)
    ) {
      return { tabId: parsed.tabId, updatedAt: parsed.updatedAt };
    }
    return null;
  } catch {
    return null;
  }
}

function writeLockRecord(record: LockRecord): void {
  try {
    localStorage.setItem(LS_ACTIVE_TAB_LOCK, JSON.stringify(record));
  } catch {
    // Ignore storage errors (fail open so app remains usable)
  }
}

function isOtherLockActive(record: LockRecord | null, myTabId: string): boolean {
  if (!record || record.tabId === myTabId) return false;
  return Date.now() - record.updatedAt < APP_CONFIG.tabLockStaleMs;
}

/**
 * 同一ブラウザ内の複数タブ同時起動を検知・排他するフック。
 * - 状態は checking / active / locked の3値（active 確定前は起動処理・通信・保存を行わない）
 * - 待機タブの自動復帰は行わず、明示的な takeOver() 操作時のみ操作権を取得する
 */
export function useMultiTabLock(): {
  lockState: TabLockState;
  isLocked: boolean;
  ownerEpoch: number;
  isOwnerActive: () => boolean;
  getOwnerEpoch: () => number;
  takeOver: () => void;
} {
  const tabIdRef = useRef<string>(generateTabId());
  const channelRef = useRef<BroadcastChannel | null>(null);
  const lockStateRef = useRef<TabLockState>('checking');
  const ownerEpochRef = useRef<number>(0);

  const [lockState, setLockState] = useState<TabLockState>('checking');
  const [ownerEpoch, setOwnerEpoch] = useState<number>(0);

  const transitionToLocked = useCallback(() => {
    if (lockStateRef.current === 'locked') return;
    lockStateRef.current = 'locked';
    ownerEpochRef.current += 1;
    setLockState('locked');
    setOwnerEpoch(ownerEpochRef.current);
  }, []);

  const claimLock = useCallback((notifyTakeover: boolean) => {
    const now = Date.now();
    const myTabId = tabIdRef.current;
    writeLockRecord({ tabId: myTabId, updatedAt: now });
    const wasActive = lockStateRef.current === 'active';
    lockStateRef.current = 'active';
    if (!wasActive || notifyTakeover) {
      ownerEpochRef.current += 1;
      setOwnerEpoch(ownerEpochRef.current);
    }
    setLockState('active');
    try {
      channelRef.current?.postMessage({
        type: notifyTakeover ? 'takeover' : 'heartbeat',
        tabId: myTabId,
        updatedAt: now,
      } satisfies LockMessage);
    } catch {
      // Ignore closed channel
    }
  }, []);

  const takeOver = useCallback(() => {
    claimLock(true);
  }, [claimLock]);

  const isOwnerActive = useCallback(() => {
    if (lockStateRef.current !== 'active') return false;
    const rec = readLockRecord();
    return !isOtherLockActive(rec, tabIdRef.current);
  }, []);

  const getOwnerEpoch = useCallback(() => ownerEpochRef.current, []);

  useEffect(() => {
    const myTabId = tabIdRef.current;

    const existing = readLockRecord();
    if (isOtherLockActive(existing, myTabId)) {
      transitionToLocked();
    } else {
      claimLock(false);
    }

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(CHANNEL_NAME);
        channelRef.current = channel;
        channel.onmessage = (event: MessageEvent<LockMessage>) => {
          const msg = event.data;
          if (!msg || typeof msg !== 'object' || msg.tabId === myTabId) {
            return;
          }
          if (msg.type === 'takeover') {
            transitionToLocked();
          } else if (msg.type === 'heartbeat') {
            if (lockStateRef.current === 'active') {
              const rec = readLockRecord();
              if (rec && rec.tabId === msg.tabId) {
                transitionToLocked();
              }
            }
          }
          // release では自動復帰せず、ユーザーの明示的な引き継ぎ操作を待つ
        };
      } catch {
        channelRef.current = null;
      }
    }

    const heartbeatTimer = window.setInterval(() => {
      if (lockStateRef.current !== 'active') {
        // 待機中（locked / checking）は自動復帰しない
        return;
      }
      const rec = readLockRecord();
      if (isOtherLockActive(rec, myTabId)) {
        transitionToLocked();
        return;
      }
      writeLockRecord({ tabId: myTabId, updatedAt: Date.now() });
      try {
        channelRef.current?.postMessage({
          type: 'heartbeat',
          tabId: myTabId,
          updatedAt: Date.now(),
        } satisfies LockMessage);
      } catch {
        // Ignore closed channel
      }
    }, APP_CONFIG.tabLockHeartbeatMs);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== LS_ACTIVE_TAB_LOCK) return;
      if (lockStateRef.current !== 'active') return;
      const rec = readLockRecord();
      if (isOtherLockActive(rec, myTabId)) {
        transitionToLocked();
      }
    };

    const releaseIfOwner = () => {
      const rec = readLockRecord();
      if (rec && rec.tabId === myTabId) {
        try {
          localStorage.removeItem(LS_ACTIVE_TAB_LOCK);
        } catch {
          // Ignore cleanup errors
        }
        try {
          channelRef.current?.postMessage({
            type: 'release',
            tabId: myTabId,
          } satisfies LockMessage);
        } catch {
          // Ignore closed channel
        }
      }
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('pagehide', releaseIfOwner);
    window.addEventListener('beforeunload', releaseIfOwner);

    return () => {
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pagehide', releaseIfOwner);
      window.removeEventListener('beforeunload', releaseIfOwner);
      releaseIfOwner();
      try {
        channel?.close();
      } catch {
        // Ignore close errors
      }
      channelRef.current = null;
    };
  }, [claimLock, transitionToLocked]);

  return {
    lockState,
    isLocked: lockState === 'locked',
    ownerEpoch,
    isOwnerActive,
    getOwnerEpoch,
    takeOver,
  };
}
