import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Flag,
  PauseCircle,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { FeedbackSubmitResult } from '../hooks/useStudyStore';
import { detectPatientPrivacyRisk } from '../schemas/aiSchemas';
import type {
  ExternalFeedbackContract,
  ExternalKnowledgeFact,
  KnowledgeFeedbackRecord,
  StudyFlashcard,
} from '../types/study';
import {
  DEFAULT_FEEDBACK_CONTRACT,
  getExternalUpstreamCardId,
} from '../utils/externalKnowledge';

interface KnowledgeFeedbackModalProps {
  card: StudyFlashcard;
  fact?: ExternalKnowledgeFact;
  feedbackContract?: ExternalFeedbackContract;
  cardFeedbacks: KnowledgeFeedbackRecord[];
  totalFeedbackCount: number;
  onSubmitFeedback: (input: {
    cardId: string;
    category: string;
    comment: string;
    pauseCard: boolean;
  }) => FeedbackSubmitResult;
  onExportFeedbackJson: (cardIdFilter?: string) => string;
  onClose: () => void;
}

export function triggerJsonDownload(jsonText: string, filename: string): void {
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const KnowledgeFeedbackModal: React.FC<KnowledgeFeedbackModalProps> = ({
  card,
  fact,
  feedbackContract = DEFAULT_FEEDBACK_CONTRACT,
  cardFeedbacks,
  totalFeedbackCount,
  onSubmitFeedback,
  onExportFeedbackJson,
  onClose,
}) => {
  const categories =
    feedbackContract.categories.length > 0
      ? feedbackContract.categories
      : DEFAULT_FEEDBACK_CONTRACT.categories;

  const [category, setCategory] = useState<string>(categories[0] ?? '疑似知识错误');
  const [comment, setComment] = useState('');
  const [pauseCard, setPauseCard] = useState<boolean>(
    (categories[0] ?? '疑似知识错误') === '疑似知识错误'
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedInfo, setSubmittedInfo] = useState<{
    feedbackId: string;
    cardPaused: boolean;
  } | null>(null);
  const [exportMsg, setExportMsg] = useState('');

  const livePrivacyCheck = useMemo(() => detectPatientPrivacyRisk(comment), [comment]);

  const handleSelectCategory = (nextCat: string) => {
    setCategory(nextCat);
    if (nextCat === '疑似知识错误') {
      setPauseCard(true);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setExportMsg('');

    const res = onSubmitFeedback({
      cardId: card.id,
      category,
      comment,
      pauseCard,
    });

    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }

    setSubmittedInfo({
      feedbackId: res.feedbackId,
      cardPaused: res.cardPaused,
    });
    setComment('');
  };

  const upstreamCardId = getExternalUpstreamCardId(card);

  const handleExport = (onlyThisCard: boolean) => {
    const json = onExportFeedbackJson(onlyThisCard ? upstreamCardId : undefined);
    const today = new Date().toISOString().slice(0, 10);
    const name = onlyThisCard
      ? `nurnote-feedback-${upstreamCardId.replace(/[^a-zA-Z0-9_-]/g, '_')}-${today}.json`
      : `nurnote-feedback-all-${today}.json`;
    triggerJsonDownload(json, name);
    setExportMsg(`已导出结构化反馈文件 ${name}`);
  };

  const meta = card.externalMeta;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="knowledge-feedback-title"
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 modal-safe-backdrop"
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 sheet-safe-bottom sm:pb-6 space-y-5 shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5 min-w-0">
            <Flag className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="knowledge-feedback-title"
                className="text-base font-bold text-slate-900 dark:text-slate-50"
              >
                知识纠错与体验反馈
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                不直接改动原始医学内容，反馈可导出为结构化 JSON 供上游核验修订
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭反馈弹窗"
            className="min-h-[40px] min-w-[40px] -mr-1.5 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Original Record Summary */}
        <div className="rounded-2xl bg-[#F6F9F9] dark:bg-[#0D1418] border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
            <span>ID: {upstreamCardId}</span>
            <span>·</span>
            <span>rev.{meta?.revision ?? 1}</span>
            {meta?.originRecordSha256 && (
              <>
                <span>·</span>
                <span title={meta.originRecordSha256}>
                  sha256:{meta.originRecordSha256.slice(0, 10)}
                </span>
              </>
            )}
          </div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
            {card.front}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
            答案：{card.back}
          </p>
          {fact?.candidate_path && (
            <p className="text-[11px] text-[#0E746D] dark:text-[#5EEAD4]">
              路径：{fact.candidate_path.join(' / ')}
            </p>
          )}
        </div>

        {/* Privacy Notice */}
        <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span>{feedbackContract.privacy}</span>
        </div>

        {submittedInfo ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>反馈已记录到本地反馈库</span>
              </div>
              <p className="text-xs text-emerald-800/90 dark:text-emerald-200/90 leading-relaxed">
                {submittedInfo.cardPaused
                  ? '该卡片已同步暂停，不会再进入今日待复习队列或定时复习；你可随时在「已暂停」列表中恢复。'
                  : '该卡片仍保留在当前复习队列中。'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleExport(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>导出全部反馈 JSON ({totalFeedbackCount})</span>
              </button>
              <button
                type="button"
                onClick={() => handleExport(true)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>仅导出此卡反馈</span>
              </button>
            </div>

            {exportMsg && (
              <p role="status" className="text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                {exportMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSubmittedInfo(null)}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                继续补充一条
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
              >
                完成返回
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Category Picker */}
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                问题类别
              </span>
              <div
                role="radiogroup"
                aria-label="选择反馈问题类别"
                className="grid grid-cols-2 sm:grid-cols-3 gap-2"
              >
                {categories.map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => handleSelectCategory(cat)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                        active
                          ? cat === '疑似知识错误'
                            ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 font-semibold'
                            : 'bg-[#EEF5F4] dark:bg-[#132629] border-[#0E746D] dark:border-[#5EEAD4] text-[#0E746D] dark:text-[#5EEAD4] font-semibold'
                          : 'bg-white dark:bg-[#0D1418] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Comment Input */}
            <div>
              <label
                htmlFor="feedback-comment-textarea"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
              >
                反馈说明
              </label>
              <textarea
                id="feedback-comment-textarea"
                rows={4}
                value={comment}
                onChange={(e) => {
                  setComment(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="例如：与203护师官方教材表述存在差异、题干指向不够明确，或希望补充某项关键数值…"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] p-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0E746D] dark:focus:border-[#5EEAD4]"
              />
              {livePrivacyCheck.hasRisk && (
                <p
                  role="alert"
                  className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 flex items-start gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{livePrivacyCheck.reason}</span>
                </p>
              )}
            </div>

            {/* Pause Card Checkbox */}
            <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 dark:bg-[#0D1418] border border-slate-200/80 dark:border-slate-800 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={pauseCard}
                onChange={(e) => setPauseCard(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#0E746D] shrink-0"
              />
              <span className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                <strong className="font-semibold inline-flex items-center gap-1">
                  <PauseCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span>同时暂停此卡片</span>
                </strong>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  暂停后将移出今日到期与定时复习队列，避免记住存疑内容；随时可手动恢复。
                </span>
              </span>
            </label>

            {errorMsg && (
              <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              {totalFeedbackCount > 0 ? (
                <button
                  type="button"
                  onClick={() => handleExport(false)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>导出已有反馈 ({totalFeedbackCount})</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] px-3.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={livePrivacyCheck.hasRisk}
                  className="min-h-[42px] px-4 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] disabled:opacity-50"
                >
                  提交反馈
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Existing Feedback History for This Card */}
        {cardFeedbacks.length > 0 && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              本卡已有反馈记录（{cardFeedbacks.length} 条）
            </p>
            <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
              {cardFeedbacks.map((fb) => (
                <div
                  key={fb.id}
                  className="rounded-xl bg-slate-50 dark:bg-[#0D1418] border border-slate-200/70 dark:border-slate-800 px-3 py-2 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                      {fb.category}
                      {fb.card_paused ? ' · 已暂停卡片' : ''}
                    </span>
                    <span className="font-mono-num">{fb.created_at.slice(0, 10)}</span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{fb.comment}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
