import { getTodayDateKey } from '../utils/studyStats';
import { StudyBackupSchema } from '../schemas/aiSchemas';
import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpCircle,
  Bell,
  CheckCircle2,
  ChevronDown,
  Database,
  Download,
  Info,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import type {
  BackupImportResult,
  ExternalPackageImportResult,
} from '../hooks/useStudyStore';
import type { ExternalKnowledgeStore } from '../types/study';
import { apiFetch } from '../utils/apiClient';
import {
  checkRelease,
  isTrial,
  clearSkippedApkVersion,
  compareVersions,
  type ReleaseCheckInfo,
} from '../utils/appUpdate';
import { clearAccessSession, setAccessSession } from '../utils/authSession';
import type { BundledKnowledgeBootstrapStatus } from '../utils/bundledKnowledge';
import { getControlledKnowledgePackUrl } from '../utils/externalKnowledge';
import {
  formatStorageBytes,
  type StorageUsageSnapshot,
} from '../utils/studyStorage';
import {
  getNotificationPermissionStatus,
  saveJsonDocument,
  requestNotificationPermissionOnDemand,
  type NotificationPermStatus,
} from '../utils/nativeBridge';

export interface AuthStatusPayload {
  authEnabled: boolean;
  authenticated: boolean;
  userSub: string | null;
  quota: {
    dateKey: string;
    userUsed: number;
    userLimit: number;
    globalUsed: number;
    globalLimit: number;
  } | null;
}

interface SettingsModalProps {
  currentVersion: string;
  externalKnowledge?: ExternalKnowledgeStore;
  bundledKnowledgeStatus?: BundledKnowledgeBootstrapStatus;
  initialExpandAdvanced?: boolean;
  storageUsage?: StorageUsageSnapshot;
  onClose: () => void;
  onExportBackup: () => string;
  onImportBackup: (rawText: string) => BackupImportResult | Promise<BackupImportResult>;
  onImportExternalKnowledge?: (
    rawText: string,
    installSource?: 'manual' | 'controlled-url'
  ) => ExternalPackageImportResult | Promise<ExternalPackageImportResult>;
  onExportFeedbackJson?: () => string;
  onAuthChanged?: (status: AuthStatusPayload) => void;
  onOpenPermissionGuide?: () => void;
  onFoundUpdate?: (release: ReleaseCheckInfo) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  currentVersion,
  externalKnowledge,
  bundledKnowledgeStatus = 'none',
  initialExpandAdvanced = false,
  storageUsage,
  onClose,
  onExportBackup,
  onImportBackup,
  onImportExternalKnowledge,
  onExportFeedbackJson,
  onAuthChanged,
  onOpenPermissionGuide,
  onFoundUpdate,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const extPackInputRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<AuthStatusPayload | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [showAdvancedKnowledge, setShowAdvancedKnowledge] = useState(initialExpandAdvanced);

  const [inviteCode, setInviteCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [authMsg, setAuthMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [diagnosing, setDiagnosing] = useState(false);
  const [diagResult, setDiagResult] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [backupMsg, setBackupMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [extMsg, setExtMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loadingBetaPack, setLoadingBetaPack] = useState(false);

  // On-demand notification permission & manual APK update check state
  const [notifStatus, setNotifStatus] = useState<NotificationPermStatus>(() =>
    getNotificationPermissionStatus()
  );
  const [requestingNotif, setRequestingNotif] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fetchAuthStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await apiFetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as AuthStatusPayload;
        setStatus(data);
        onAuthChanged?.(data);
      }
    } catch {
      // Offline mode — leave status null gracefully
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    fetchAuthStatus();
  }, []);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMsg(null);
    if (!inviteCode.trim()) {
      setAuthMsg({ type: 'err', text: '请先输入邀请码。' });
      return;
    }
    setRedeeming(true);
    try {
      const res = await apiFetch('/api/auth/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteCode: inviteCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '邀请码校验失败，请核对后重试。');
      }
      if (data.token) {
        setAccessSession(data.token, data.userSub ?? null);
      }
      setInviteCode('');
      setAuthMsg({ type: 'ok', text: '邀请码验证成功，当前会话已解锁 AI 功能。' });
      await fetchAuthStatus();
    } catch (err) {
      setAuthMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '验证失败，请检查网络连接。',
      });
    } finally {
      setRedeeming(false);
    }
  };

  const handleSignOut = async () => {
    clearAccessSession();
    setAuthMsg({ type: 'ok', text: '已清除本次会话的访问凭证。' });
    setDiagResult(null);
    await fetchAuthStatus();
  };

  const handleDiagnoseAi = async () => {
    setDiagResult(null);
    setDiagnosing(true);
    try {
      const res = await apiFetch('/api/ai/diagnose', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI 连通检测未通过。');
      }
      setDiagResult({
        type: 'ok',
        text: `连通正常 · 模型 ${data.model} · 实测响应 ${data.latencyMs}ms`,
      });
      await fetchAuthStatus();
    } catch (err) {
      setDiagResult({
        type: 'err',
        text: err instanceof Error ? err.message : '连通检测失败，请稍后重试。',
      });
    } finally {
      setDiagnosing(false);
    }
  };

  const [pendingRestore, setPendingRestore] = useState<{
    raw: string; date: string; cards: number; mistakes: number; starred: number;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const handleDownloadBackup = async () => {
    setBackupMsg(null);
    setBackupBusy(true);
    try {
      const name = `nurnote-backup-${getTodayDateKey()}.json`;
      setBackupMsg({ type: 'ok', text: await saveJsonDocument(onExportBackup(), name) });
    } catch {
      setBackupMsg({ type: 'err', text: '导出失败，请检查可用空间后重试。' });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || backupBusy) return;
    setPendingRestore(null);
    setBackupMsg(null);
    setBackupBusy(true);
    try {
      const raw = await file.text();
      const backup = StudyBackupSchema.parse(JSON.parse(raw));
      const date = new Date(backup.exportedAt);
      setPendingRestore({
        raw, date: Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN') : '时间未知',
        cards: backup.data.cards.length, mistakes: backup.data.mistakes.length,
        starred: backup.data.cards.filter(card => card.starred).length,
      });
    } catch {
      setBackupMsg({ type: 'err', text: '无法读取有效的学习备份，请选择导出的 JSON 文件。本机数据未改动。' });
    } finally {
      setBackupBusy(false);
    }
  };

  const confirmRestore = async () => {
    if (!pendingRestore || backupBusy) return;
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const result = await onImportBackup(pendingRestore.raw);
      if (result.ok) {
        setPendingRestore(null);
        setBackupMsg({ type: 'ok', text: `已恢复 ${result.cardCount} 张闪卡与 ${result.mistakeCount} 条拍题记录。` });
      } else {
        setBackupMsg({ type: 'err', text: result.error });
      }
    } catch {
      setBackupMsg({ type: 'err', text: '恢复未完成，请检查备份和可用空间。' });
    } finally {
      setBackupBusy(false);
    }
  };

  const controlledPackUrl = getControlledKnowledgePackUrl();

  const formatExternalImportMessage = (result: ExternalPackageImportResult): { type: 'ok' | 'err'; text: string } => {
    if (!result.ok) {
      return { type: 'err', text: result.error };
    }
    const s = result.summary;
    if (s.idempotent) {
      return {
        type: 'ok',
        text: `幂等校验通过（${s.packageId} · ${s.schemaVersion}）：SHA-256 完整性已验，内容与本地版本完全一致，未重复写入。`,
      };
    }
    const extras: string[] = [];
    if (s.relearnFlaggedCards > 0) extras.push(`${s.relearnFlaggedCards} 张答案修订待重学`);
    if (s.revokedCards > 0) extras.push(`${s.revokedCards} 张已撤回`);
    return {
      type: 'ok',
      text: `${s.isUpdate ? '增量更新' : '导入'}成功（${s.packageId} · SHA-256 已验）：新增 ${s.addedCards} 张、更新 ${s.updatedCards} 张、不变 ${s.unchangedCards} 张${
        extras.length > 0 ? `（${extras.join('，')}）` : ''
      }，FSRS 历史已保留。`,
    };
  };

  const handleExtPackFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onImportExternalKnowledge) return;
    setExtMsg(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const result = await onImportExternalKnowledge(text, 'manual');
      setExtMsg(formatExternalImportMessage(result));
      if (extPackInputRef.current) extPackInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const handleLoadControlledPackInSettings = async () => {
    if (!onImportExternalKnowledge || !controlledPackUrl) return;
    setExtMsg(null);
    setLoadingBetaPack(true);
    try {
      const res = await fetch(controlledPackUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.text();
      const result = await onImportExternalKnowledge(raw, 'controlled-url');
      setExtMsg(formatExternalImportMessage(result));
    } catch {
      setExtMsg({ type: 'err', text: '读取受控分发知识包失败，请改用本地 JSON 导入。' });
    } finally {
      setLoadingBetaPack(false);
    }
  };

  const handleDownloadFeedbackInSettings = async () => {
    if (!onExportFeedbackJson) return;
    setExtMsg(null);
    try {
      const name = `nurnote-feedback-${getTodayDateKey()}.json`;
      setExtMsg({ type: 'ok', text: await saveJsonDocument(onExportFeedbackJson(), name) });
    } catch {
      setExtMsg({ type: 'err', text: '反馈保存失败，请重试。' });
    }
  };

  const handleEnableNotification = async () => {
    setRequestingNotif(true);
    try {
      const next = await requestNotificationPermissionOnDemand();
      setNotifStatus(next);
    } finally {
      setRequestingNotif(false);
    }
  };

  const handleManualUpdateCheck = async () => {
    setUpdateMsg(null);
    setCheckingUpdate(true);
    try {
      const data = await checkRelease();
      if (compareVersions(currentVersion, data.latestVersion) === 1) {
        clearSkippedApkVersion();
        onFoundUpdate?.(data);
      } else {
        setUpdateMsg({
          type: 'ok',
          text: `当前已是最新${isTrial ? '试学版' : '正式版'}（v${currentVersion.replace(/^v/i, '')}）。`,
        });
      }
    } catch {
      setUpdateMsg({ type: 'err', text: '暂时无法核对版本，请检查网络后重试。' });
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 modal-safe-backdrop"
    >
      <div className="w-full sm:max-w-lg max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 sheet-safe-bottom sm:pb-6 space-y-6 shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
            <h2
              id="settings-modal-title"
              className="text-base font-bold text-slate-900 dark:text-slate-50"
            >
              设置与数据备份
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置窗口"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section 1: Invite Code & AI Diagnostics */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
              <span>AI 访问口令与配额</span>
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {loadingStatus
                ? '检测中...'
                : !status
                ? '离线模式'
                : !status.authEnabled
                ? '当前未开启口令限制'
                : status.authenticated
                ? '本次会话已解锁'
                : '待输入邀请码'}
            </span>
          </div>

          {status?.quota && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              今日个人 AI 已用{' '}
              <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                {status.quota.userUsed}/{status.quota.userLimit}
              </span>{' '}
              次 · 全站今日{' '}
              <span className="font-mono-num">
                {status.quota.globalUsed}/{status.quota.globalLimit}
              </span>{' '}
              次
            </p>
          )}

          {status?.authEnabled && !status.authenticated && (
            <form onSubmit={handleRedeem} className="space-y-2.5">
              <div className="flex gap-2">
                <label htmlFor="invite-code-input" className="sr-only">
                  输入邀请码
                </label>
                <input
                  id="invite-code-input"
                  type="password"
                  autoComplete="off"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="输入专属邀请码解锁 AI 拍题与制卡"
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
                <button
                  type="submit"
                  disabled={redeeming}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {redeeming && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>解锁</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                凭证仅保留在本次会话内存中，关闭应用后不留存明文；刷卡与离线听学无需口令。
              </p>
            </form>
          )}

          {status?.authEnabled && status.authenticated && (
            <div className="rounded-2xl bg-[#EEF5F4] dark:bg-[#132629] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#0E746D] dark:text-[#5EEAD4]">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>AI 功能已解锁（会话级临时凭证）</span>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>锁定</span>
              </button>
            </div>
          )}

          {authMsg && (
            <p
              role={authMsg.type === 'err' ? 'alert' : 'status'}
              className={`text-xs font-medium ${
                authMsg.type === 'err'
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {authMsg.text}
            </p>
          )}

          {/* Live AI Ping Diagnostic */}
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              验证真实 AI 模型链路是否畅通
            </span>
            <button
              type="button"
              onClick={handleDiagnoseAi}
              disabled={diagnosing}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#0E746D] hover:text-[#0E746D] dark:hover:text-[#5EEAD4] disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {diagnosing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{diagnosing ? '正在实测...' : '检测 AI 真实连通'}</span>
            </button>
          </div>
          {diagResult && (
            <p
              role={diagResult.type === 'err' ? 'alert' : 'status'}
              className={`text-xs font-medium ${
                diagResult.type === 'err'
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {diagResult.text}
            </p>
          )}
        </section>

        {/* Section 2: Study Data Backup & Restore */}
        <section className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              学习记录备份与本地容量
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              所有闪卡 FSRS 复习进度与拍题本默认保存在本机。换手机、卸载重装或清缓存前，请先导出 JSON 备份。文件未加密，含学习内容和个人记录，请勿公开分享。
            </p>
          </div>

          {storageUsage && (
            <div className="rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] border border-slate-200/80 dark:border-slate-800 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {storageUsage.backend === 'indexeddb'
                    ? 'IndexedDB 已用容量'
                    : 'LocalStorage 已用容量'}
                </span>
                <span className="font-mono-num text-slate-600 dark:text-slate-300 tabular-nums">
                  {formatStorageBytes(storageUsage.usedBytes)} / {formatStorageBytes(storageUsage.hardLimitBytes)} ({storageUsage.usagePercent}%)
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    storageUsage.level === 'critical'
                      ? 'bg-rose-600 dark:bg-rose-400'
                      : storageUsage.level === 'warning'
                      ? 'bg-amber-500 dark:bg-amber-400'
                      : 'bg-[#0E746D] dark:bg-[#2DD4BF]'
                  }`}
                  style={{ width: `${Math.max(4, Math.min(100, storageUsage.usagePercent))}%` }}
                />
              </div>
              <p
                className={`text-xs leading-relaxed ${
                  storageUsage.level === 'critical'
                    ? 'text-rose-700 dark:text-rose-300 font-medium'
                    : storageUsage.level === 'warning'
                    ? 'text-amber-800 dark:text-amber-300 font-medium'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {storageUsage.warningMessage ??
                  (storageUsage.backend === 'indexeddb'
                    ? '已启用 IndexedDB 事务存储（支持数千张大规模知识库，旧 LocalStorage 数据自动迁移），支持失败回滚与 JSON 备份恢复。'
                    : '当前环境降级使用 LocalStorage 存储；建议及时导出 JSON 备份。')}
              </p>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFile}
            className="sr-only"
            id="backup-import-file"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={backupBusy}
              onClick={handleDownloadBackup}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>导出 JSON 备份</span>
            </button>

            <button
              type="button"
              disabled={backupBusy}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>导入备份恢复</span>
            </button>
          </div>

          {pendingRestore && (
            <div role="region" aria-label="恢复预览" className="rounded-2xl p-4 space-y-2 bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100 text-sm">
              <p className="font-semibold">备份时间 · {pendingRestore.date}</p>
              <p>{pendingRestore.cards} 张闪卡 · {pendingRestore.starred} 张收藏 · {pendingRestore.mistakes} 条拍题记录</p>
              <p>恢复会替换本机学习进度、收藏和设置。建议先导出当前备份。</p>
              <div className="flex gap-2">
                <button type="button" disabled={backupBusy} className="flex-1 min-h-[44px] rounded-xl border border-current"
                  onClick={() => setPendingRestore(null)}>取消恢复</button>
                <button type="button" disabled={backupBusy} className="flex-1 min-h-[44px] rounded-xl bg-amber-800 text-white"
                  onClick={confirmRestore}>确认覆盖恢复</button>
              </div>
            </div>
          )}

          {backupMsg && (
            <p
              role={backupMsg.type === 'err' ? 'alert' : 'status'}
              className={`text-xs font-medium ${
                backupMsg.type === 'err'
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {backupMsg.text}
            </p>
          )}
        </section>

        {/* Section 3: Permission Guide, On-Demand Notifications & APK Update Check */}
        <section className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            权限说明与版本更新
          </h3>

          {/* Permission guide & on-demand notification permission */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              相机、系统选图与通知用途说明
            </span>
            {onOpenPermissionGuide && (
              <button
                type="button"
                onClick={onOpenPermissionGuide}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#0E746D] hover:text-[#0E746D] dark:hover:text-[#5EEAD4] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Info className="w-3.5 h-3.5" aria-hidden="true" />
                <span>查看权限说明</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              系统通知权限（不自动发送提醒）
            </span>
            {notifStatus === 'granted' ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>已授权</span>
              </span>
            ) : notifStatus === 'denied' ? (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                已在系统关闭（可前往系统设置开启）
              </span>
            ) : notifStatus === 'unsupported' ? (
              <span className="text-xs text-slate-400">当前环境暂不支持</span>
            ) : (
              <button
                type="button"
                onClick={handleEnableNotification}
                disabled={requestingNotif}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#0E746D] hover:text-[#0E746D] dark:hover:text-[#5EEAD4] disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{requestingNotif ? '申请中...' : '允许通知'}</span>
              </button>
            )}
          </div>

          {/* Version & Manual Release Update Check */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {isTrial ? '试学版' : '当前版本'} <strong className="font-mono-num text-slate-800 dark:text-slate-200">v{currentVersion.replace(/^v/i, '')}</strong>
            </span>
            <button
              type="button"
              onClick={handleManualUpdateCheck}
              disabled={checkingUpdate}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#0E746D] hover:text-[#0E746D] dark:hover:text-[#5EEAD4] disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {checkingUpdate ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{checkingUpdate ? '正在检查...' : '检查新版本'}</span>
            </button>
          </div>
          {updateMsg && (
            <p
              role={updateMsg.type === 'err' ? 'alert' : 'status'}
              className={`text-xs font-medium ${
                updateMsg.type === 'err'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {updateMsg.text}
            </p>
          )}
        </section>

        {/* Section 4: Collapsible Advanced Settings — Knowledge Maintenance & Version Management */}
        {onImportExternalKnowledge && (
          <section className="pt-5 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              aria-expanded={showAdvancedKnowledge}
              onClick={() => setShowAdvancedKnowledge((v) => !v)}
              className="w-full min-h-[42px] flex items-center justify-between gap-2 text-left rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/50 px-2 -mx-2 transition-colors"
            >
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>高级设置 · 知识库维护与版本管理</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${
                  showAdvancedKnowledge ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {showAdvancedKnowledge && (
              <div className="mt-3 rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Database className="w-3.5 h-3.5 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                      <span>当前内置 / 已安装知识包</span>
                    </span>
                    <span className="text-xs text-amber-800 dark:text-amber-300 font-medium">
                      私有试学版 · 正式发布阻断
                    </span>
                  </div>

                  {externalKnowledge && externalKnowledge.packages.length > 0 ? (
                    <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 tabular-nums">
                      <p className="font-mono-num break-all">
                        {externalKnowledge.packages[0].package_id} ({externalKnowledge.packages[0].schema_version})
                      </p>
                      <p>
                        来源：
                        {externalKnowledge.packages[0].installedFrom === 'bundled'
                          ? '安装包内置自动初始化'
                          : externalKnowledge.packages[0].installedFrom === 'controlled-url'
                          ? '受控分发同步'
                          : '本地 JSON 维护导入'}
                        {bundledKnowledgeStatus === 'newer-installed'
                          ? '（当前版本高于内置包）'
                          : ''}
                        {' · '}
                        {Object.keys(externalKnowledge.facts).length} 条事实 ·{' '}
                        {externalKnowledge.packages[0].counts.cards} 张卡片 ·{' '}
                        {externalKnowledge.feedbacks.length} 条反馈
                      </p>
                      {(externalKnowledge.packages[0].verified_sha256 ||
                        externalKnowledge.packages[0].package_sha256) && (
                        <p className="font-mono-num text-[11px] text-emerald-700 dark:text-emerald-400">
                          SHA-256 已验：
                          {(
                            externalKnowledge.packages[0].verified_sha256 ??
                            externalKnowledge.packages[0].package_sha256 ??
                            ''
                          ).slice(0, 16)}
                          …（仅完整性校验）
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      当前为公开构建版（未内置私有试学知识库）。如需测试或维护，可通过下方按钮导入本地 JSON 知识包。
                    </p>
                  )}
                </div>

                <input
                  ref={extPackInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleExtPackFile}
                  className="sr-only"
                  id="settings-external-pack-file"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => extPackInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>导入 / 增量更新本地 JSON</span>
                  </button>
                  {controlledPackUrl && (
                    <button
                      type="button"
                      onClick={handleLoadControlledPackInSettings}
                      disabled={loadingBetaPack}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#CBE0DD] dark:border-[#1E3B40] text-[#0E746D] dark:text-[#5EEAD4] text-xs font-semibold hover:bg-[#EEF5F4] dark:hover:bg-[#132629] disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {loadingBetaPack && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                      <span>从受控分发地址同步</span>
                    </button>
                  )}
                  {onExportFeedbackJson && (
                    <button
                      type="button"
                      onClick={handleDownloadFeedbackInSettings}
                      disabled={(externalKnowledge?.feedbacks.length ?? 0) === 0}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>导出反馈 JSON ({externalKnowledge?.feedbacks.length ?? 0})</span>
                    </button>
                  )}
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  增量更新自动校验规范化 JSON 的 SHA-256、fact/card revision 与独立命名空间，保留原有 FSRS 复习历史、收藏、暂停与反馈记录；试学内容不用于临床决策。
                </p>

                {extMsg && (
                  <p
                    role={extMsg.type === 'err' ? 'alert' : 'status'}
                    className={`text-xs font-medium ${
                      extMsg.type === 'err'
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {extMsg.text}
                  </p>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
