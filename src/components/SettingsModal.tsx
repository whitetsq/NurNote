import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpCircle,
  Bell,
  CheckCircle2,
  Download,
  Info,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { BackupImportResult } from '../hooks/useStudyStore';
import { apiFetch } from '../utils/apiClient';
import {
  clearSkippedApkVersion,
  compareVersions,
  type ReleaseCheckInfo,
} from '../utils/appUpdate';
import { clearAccessSession, setAccessSession } from '../utils/authSession';
import {
  getNotificationPermissionStatus,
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
  onClose: () => void;
  onExportBackup: () => string;
  onImportBackup: (rawText: string) => BackupImportResult;
  onAuthChanged?: (status: AuthStatusPayload) => void;
  onOpenPermissionGuide?: () => void;
  onFoundUpdate?: (release: ReleaseCheckInfo) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  currentVersion,
  onClose,
  onExportBackup,
  onImportBackup,
  onAuthChanged,
  onOpenPermissionGuide,
  onFoundUpdate,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<AuthStatusPayload | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [inviteCode, setInviteCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [authMsg, setAuthMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [diagnosing, setDiagnosing] = useState(false);
  const [diagResult, setDiagResult] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [backupMsg, setBackupMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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

  const handleDownloadBackup = () => {
    setBackupMsg(null);
    try {
      const jsonText = onExportBackup();
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const today = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nurnote-backup-${today}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupMsg({ type: 'ok', text: `已导出学习备份文件 nurnote-backup-${today}.json。` });
    } catch {
      setBackupMsg({ type: 'err', text: '导出失败，请重试。' });
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const result = onImportBackup(text);
      if (result.ok) {
        setBackupMsg({
          type: 'ok',
          text: `已恢复 ${result.cardCount} 张闪卡与 ${result.mistakeCount} 条拍题记录。`,
        });
      } else {
        setBackupMsg({ type: 'err', text: result.error });
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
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
      const res = await apiFetch('/api/app/latest-release');
      const data = (await res.json()) as ReleaseCheckInfo & { error?: string };
      if (!res.ok || !data.ok || !data.latestVersion) {
        setUpdateMsg({
          type: 'err',
          text: data.error || '暂时无法连接到更新服务，请稍后再试。',
        });
        return;
      }
      if (compareVersions(currentVersion, data.latestVersion) === 1) {
        clearSkippedApkVersion();
        onFoundUpdate?.(data);
      } else {
        setUpdateMsg({
          type: 'ok',
          text: `当前已是最新正式版（v${currentVersion.replace(/^v/i, '')}）。`,
        });
      }
    } catch {
      setUpdateMsg({ type: 'err', text: '网络不可用，无法检查更新。' });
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
              口令设置与数据备份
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
              学习记录备份与恢复
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              所有闪卡 FSRS 复习进度与拍题本默认保存在本机。换手机、卸载重装或清缓存前，建议导出 JSON 备份文件妥善保管。
            </p>
          </div>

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
              onClick={handleDownloadBackup}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>导出 JSON 备份</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>导入备份恢复</span>
            </button>
          </div>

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
              复习提醒通知（按需开启）
            </span>
            {notifStatus === 'granted' ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>已开启</span>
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
                <span>{requestingNotif ? '申请中...' : '开启提醒通知'}</span>
              </button>
            )}
          </div>

          {/* Version & Manual Release Update Check */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              当前版本 <strong className="font-mono-num text-slate-800 dark:text-slate-200">v{currentVersion.replace(/^v/i, '')}</strong>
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
      </div>
    </div>
  );
};
