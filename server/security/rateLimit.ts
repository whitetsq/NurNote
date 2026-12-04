import fs from 'fs';
import path from 'path';

export interface QuotaLimits {
  maxPerMinutePerUser: number;
  maxConcurrentPerUser: number;
  maxDailyPerUser: number;
  maxDailyGlobal: number;
  persistFilePath?: string;
}

interface PersistedQuotaState {
  dateKey: string;
  globalCount: number;
  userCounts: Record<string, number>;
}

export interface QuotaCheckResult {
  allowed: boolean;
  code?: 'RATE_LIMITED' | 'CONCURRENCY_LIMIT' | 'USER_DAILY_QUOTA' | 'GLOBAL_DAILY_BUDGET';
  message?: string;
  retryAfterSec?: number;
  remainingUserDaily?: number;
}

function getDateKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export class AiQuotaGuard {
  private readonly limits: QuotaLimits;
  private readonly minuteWindow = new Map<string, number[]>();
  private readonly inflight = new Map<string, number>();
  private state: PersistedQuotaState;

  constructor(limits: QuotaLimits, nowMs = Date.now()) {
    this.limits = limits;
    this.state = {
      dateKey: getDateKey(nowMs),
      globalCount: 0,
      userCounts: {},
    };
    this.loadPersisted(nowMs);
  }

  private loadPersisted(nowMs: number) {
    if (!this.limits.persistFilePath) return;
    try {
      if (!fs.existsSync(this.limits.persistFilePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.limits.persistFilePath, 'utf8')) as PersistedQuotaState;
      if (raw && raw.dateKey === getDateKey(nowMs)) {
        this.state = {
          dateKey: raw.dateKey,
          globalCount: Number(raw.globalCount) || 0,
          userCounts: raw.userCounts && typeof raw.userCounts === 'object' ? raw.userCounts : {},
        };
      }
    } catch {
      // Fall back to fresh in-memory counters if persistence file is unreadable
    }
  }

  private savePersisted() {
    if (!this.limits.persistFilePath) return;
    try {
      const dir = path.dirname(this.limits.persistFilePath);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.limits.persistFilePath, JSON.stringify(this.state), 'utf8');
    } catch {
      // Do not crash requests on read-only container filesystems
    }
  }

  private rolloverIfNeeded(nowMs: number) {
    const today = getDateKey(nowMs);
    if (this.state.dateKey !== today) {
      this.state = {
        dateKey: today,
        globalCount: 0,
        userCounts: {},
      };
      this.savePersisted();
    }
  }

  acquire(userKey: string, nowMs = Date.now()): QuotaCheckResult {
    this.rolloverIfNeeded(nowMs);

    // 1. Concurrency guard
    const currentInflight = this.inflight.get(userKey) ?? 0;
    if (currentInflight >= this.limits.maxConcurrentPerUser) {
      return {
        allowed: false,
        code: 'CONCURRENCY_LIMIT',
        message: '上一条 AI 请求还在处理中，请稍候片刻再发。',
        retryAfterSec: 3,
      };
    }

    // 2. Per-minute sliding window
    const timestamps = (this.minuteWindow.get(userKey) ?? []).filter(
      (ts) => nowMs - ts < 60_000
    );
    if (timestamps.length >= this.limits.maxPerMinutePerUser) {
      return {
        allowed: false,
        code: 'RATE_LIMITED',
        message: '操作太快啦，请 1 分钟后再继续调用 AI。',
        retryAfterSec: 30,
      };
    }

    // 3. Global daily budget cap
    if (this.state.globalCount >= this.limits.maxDailyGlobal) {
      return {
        allowed: false,
        code: 'GLOBAL_DAILY_BUDGET',
        message: '今日服务整体 AI 预算配额已达上限，请明天再试或联系管理员调整。',
      };
    }

    // 4. Per-user daily quota
    const userCount = this.state.userCounts[userKey] ?? 0;
    if (userCount >= this.limits.maxDailyPerUser) {
      return {
        allowed: false,
        code: 'USER_DAILY_QUOTA',
        message: `今日 AI 调用已达个人上限（${this.limits.maxDailyPerUser} 次/天），闪卡复习与离线听学不受限制。`,
        remainingUserDaily: 0,
      };
    }

    // Reserve slot
    timestamps.push(nowMs);
    this.minuteWindow.set(userKey, timestamps);
    this.inflight.set(userKey, currentInflight + 1);
    this.state.globalCount += 1;
    this.state.userCounts[userKey] = userCount + 1;
    this.savePersisted();

    return {
      allowed: true,
      remainingUserDaily: Math.max(0, this.limits.maxDailyPerUser - this.state.userCounts[userKey]),
    };
  }

  release(userKey: string) {
    const current = this.inflight.get(userKey) ?? 0;
    if (current <= 1) {
      this.inflight.delete(userKey);
    } else {
      this.inflight.set(userKey, current - 1);
    }
  }

  getUsageSnapshot(userKey?: string, nowMs = Date.now()) {
    this.rolloverIfNeeded(nowMs);
    return {
      dateKey: this.state.dateKey,
      globalUsed: this.state.globalCount,
      globalLimit: this.limits.maxDailyGlobal,
      userUsed: userKey ? this.state.userCounts[userKey] ?? 0 : 0,
      userLimit: this.limits.maxDailyPerUser,
    };
  }
}
