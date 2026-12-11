import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import { detectPatientPrivacyRisk } from '../schemas/aiSchemas';
import type { ClinicalCase, NursingSubject } from '../types/study';
import { apiFetch } from '../utils/apiClient';

interface CaseTutorViewProps {
  cases: ClinicalCase[];
  onAddCase: (newCase: Omit<ClinicalCase, 'id' | 'source'>) => ClinicalCase;
  onCaseCompleted: () => void;
  onSaveAsFlashcard: (card: {
    subject: NursingSubject;
    chapter: string;
    front: string;
    back: string;
    mnemonic: string;
    linkNote: string;
    source?: 'mistake';
    verificationStatus?: 'builtin' | 'ai-unverified' | 'user-verified';
  }) => void;
  onOpenSettings?: () => void;
}

interface TutorMsg {
  role: 'user' | 'assistant';
  content: string;
}

const TOPIC_SUGGESTIONS = ['急性心肌梗死', '肝硬化腹水', '小儿肺炎', '新生儿黄疸'];

export const CaseTutorView: React.FC<CaseTutorViewProps> = ({
  cases,
  onAddCase,
  onCaseCompleted,
  onSaveAsFlashcard,
  onOpenSettings,
}) => {
  const [activeCaseId, setActiveCaseId] = useState<string>(cases[0]?.id ?? '');
  const [questionIdx, setQuestionIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [showHint, setShowHint] = useState<Record<string, boolean>>({});
  const [completedCases, setCompletedCases] = useState<Record<string, boolean>>({});
  const [savedQIds, setSavedQIds] = useState<Record<string, boolean>>({});

  // On-demand Socratic Tutor Bottom Sheet
  const [showTutorSheet, setShowTutorSheet] = useState(false);
  const [chatHistory, setChatHistory] = useState<TutorMsg[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');

  // On-demand Custom AI Case Modal
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [customTopic, setCustomTopic] = useState('');
  const [generatingCase, setGeneratingCase] = useState(false);
  const [genError, setGenError] = useState('');

  const activeCase = cases.find((c) => c.id === activeCaseId) ?? cases[0];
  const currentQ = activeCase?.questions[questionIdx] ?? activeCase?.questions[0];

  const selectCase = (id: string) => {
    setActiveCaseId(id);
    setQuestionIdx(0);
    setChatHistory([]);
    setChatError('');
  };

  const handleChooseOption = (optionIdx: number) => {
    if (!activeCase || !currentQ) return;
    const key = `${activeCase.id}-${currentQ.id}`;
    if (answers[key] !== undefined) return;
    const nextAnswers = { ...answers, [key]: optionIdx };
    setAnswers(nextAnswers);

    const allDone = activeCase.questions.every(
      (q) => nextAnswers[`${activeCase.id}-${q.id}`] !== undefined
    );
    if (allDone && !completedCases[activeCase.id]) {
      setCompletedCases((prev) => ({ ...prev, [activeCase.id]: true }));
      onCaseCompleted();
    }
  };

  const askTutor = async (promptText: string) => {
    if (!activeCase || !currentQ || !promptText.trim()) return;
    setChatError('');
    const privacyCheck = detectPatientPrivacyRisk(promptText);
    if (privacyCheck.hasRisk) {
      setChatError(privacyCheck.reason || '请勿输入真实患者姓名、住院号、身份证号或手机号。');
      return;
    }
    const key = `${activeCase.id}-${currentQ.id}`;
    const chosenIdx = answers[key];
    const userMsg: TutorMsg = { role: 'user', content: promptText.trim() };
    const nextHistory = [...chatHistory, userMsg];
    setChatHistory(nextHistory);
    setChatInput('');
    setChatLoading(true);

    try {
      const res = await apiFetch('/api/ai/case-tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseVignette: activeCase.vignette,
          questionStem: currentQ.stem,
          options: currentQ.options,
          correctOption: currentQ.options[currentQ.correctIndex],
          selectedOption: chosenIdx !== undefined ? currentQ.options[chosenIdx] : undefined,
          userMessage: promptText.trim(),
          history: chatHistory,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'AUTH_REQUIRED' && onOpenSettings) {
          setShowTutorSheet(false);
          onOpenSettings();
        }
        throw new Error(data.error || '带教点拨暂时不可用，请稍后再试。');
      }
      setChatHistory([...nextHistory, { role: 'assistant', content: data.reply }]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : '追问请求失败，请稍后重试。');
    } finally {
      setChatLoading(false);
    }
  };

  const handleGenerateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenError('');
    if (!customTopic.trim()) {
      setGenError('请输入想专项练习的疾病主题，例如：急性心肌梗死、小儿肺炎。');
      return;
    }
    const privacyCheck = detectPatientPrivacyRisk(customTopic);
    if (privacyCheck.hasRisk) {
      setGenError(privacyCheck.reason || '请勿输入真实患者隐私信息。');
      return;
    }
    setGeneratingCase(true);
    try {
      const res = await apiFetch('/api/ai/generate-case', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: customTopic.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'AUTH_REQUIRED' && onOpenSettings) {
          setShowGenerateModal(false);
          onOpenSettings();
        }
        throw new Error(data.error || '病例生成失败，请稍后重试。');
      }
      const created = onAddCase(data);
      setCustomTopic('');
      setShowGenerateModal(false);
      selectCase(created.id);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : '病例生成失败，请稍后重试。');
    } finally {
      setGeneratingCase(false);
    }
  };

  if (!activeCase || !currentQ) {
    return null;
  }

  const answerKey = `${activeCase.id}-${currentQ.id}`;
  const chosenIdx = answers[answerKey];
  const isAnswered = chosenIdx !== undefined;
  const isCorrect = isAnswered && chosenIdx === currentQ.correctIndex;
  const isHintVisible = Boolean(showHint[answerKey]);

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      {/* Compact Header with Single Right Action */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-50">
            A3/A4 临床病例
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            先盯异常指标再作答，拿不准时再呼出带教点拨
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setGenError('');
            setShowGenerateModal(true);
          }}
          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#0E746D] hover:text-[#0E746D] dark:hover:text-[#5EEAD4] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>AI 换新病例</span>
        </button>
      </div>

      {/* Case Switcher Tabs */}
      <div
        role="tablist"
        aria-label="选择临床病例"
        className="flex items-center gap-2 overflow-x-auto max-w-full pb-1"
      >
        {cases.map((c) => {
          const active = c.id === activeCase.id;
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectCase(c.id)}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-medium text-left transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {c.department} · {c.title.slice(0, 14)}
              {c.title.length > 14 ? '…' : ''}
            </button>
          );
        })}
      </div>

      {/* Focused Single-Column Clinical Vignette + Vitals */}
      <section className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          <span className="font-medium text-[#0E746D] dark:text-[#5EEAD4]">
            {activeCase.department}
          </span>{' '}
          · {activeCase.subject} · 共 {activeCase.questions.length} 小题 ·{' '}
          <span
            className={
              activeCase.source === 'ai' ? 'text-amber-700 dark:text-amber-400 font-medium' : ''
            }
          >
            {activeCase.source === 'ai' ? 'AI 生成 · 供练习核对' : '内置经典'}
          </span>
        </p>
        <h2 className="mt-1.5 text-lg font-bold text-slate-900 dark:text-slate-50">
          {activeCase.title}
        </h2>
        <p className="mt-2.5 text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed">
          {activeCase.vignette}
        </p>

        {/* Structured Vitals / Lab Readout */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {activeCase.vitals.map((v) => (
            <div
              key={v.label}
              className={`rounded-xl p-3 border ${
                v.abnormal
                  ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-900/60'
                  : 'bg-slate-50 dark:bg-[#0E161A] border-slate-200/70 dark:border-slate-800'
              }`}
            >
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{v.label}</p>
              <p
                className={`mt-1 font-mono-num text-sm font-semibold ${
                  v.abnormal
                    ? 'text-amber-800 dark:text-amber-300'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {v.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Focused Active Question Card */}
      <section className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1.5">
            {activeCase.questions.map((q, idx) => {
              const qAns = answers[`${activeCase.id}-${q.id}`];
              const qCorrect = qAns === q.correctIndex;
              const active = idx === questionIdx;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setQuestionIdx(idx)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#0E746D] text-white'
                      : qAns !== undefined
                      ? qCorrect
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  第 {idx + 1} 题
                </button>
              );
            })}
          </div>

          {!isAnswered && (
            <button
              type="button"
              onClick={() =>
                setShowHint((prev) => ({ ...prev, [answerKey]: !prev[answerKey] }))
              }
              className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] hover:bg-[#EEF5F4] dark:hover:bg-[#16292D] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isHintVisible ? '收起题眼' : '题眼提示'}</span>
            </button>
          )}
        </div>

        <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-50 leading-relaxed">
          {currentQ.stem}
        </h3>

        {isHintVisible && !isAnswered && (
          <div className="mt-3 rounded-2xl bg-[#EEF5F4] dark:bg-[#132629] p-3.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            <strong className="text-[#0E746D] dark:text-[#5EEAD4]">题眼引导：</strong>
            {currentQ.socraticHint}
          </div>
        )}

        <div className="mt-4 space-y-2.5">
          {currentQ.options.map((opt, idx) => {
            const selected = chosenIdx === idx;
            const rightOpt = idx === currentQ.correctIndex;
            let style =
              'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F171B] text-slate-800 dark:text-slate-200 hover:border-[#0E746D]';
            if (isAnswered) {
              if (rightOpt) {
                style =
                  'border-emerald-400 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200';
              } else if (selected) {
                style =
                  'border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200';
              } else {
                style =
                  'border-slate-200/60 dark:border-slate-800/60 bg-slate-50/50 dark:bg-[#0D1418] text-slate-400 dark:text-slate-500';
              }
            }
            return (
              <button
                key={opt}
                type="button"
                disabled={isAnswered}
                onClick={() => handleChooseOption(idx)}
                className={`w-full min-h-[48px] text-left rounded-2xl border px-4 py-3 text-sm leading-relaxed transition-colors flex items-center justify-between gap-3 ${style}`}
              >
                <span>{opt}</span>
                {isAnswered && rightOpt && (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
                {isAnswered && selected && !rightOpt && (
                  <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {/* Subtle on-demand preceptor trigger before answering */}
        {!isAnswered && (
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex justify-end">
            <button
              type="button"
              onClick={() => setShowTutorSheet(true)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#0E746D] dark:hover:text-[#5EEAD4] hover:bg-slate-50 dark:hover:bg-slate-800/70 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>卡住了 · 请带教点拨</span>
            </button>
          </div>
        )}

        {/* Answer Feedback + On-demand Tutor Trigger */}
        {isAnswered && (
          <div className="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <p
              className={`text-sm font-semibold ${
                isCorrect
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {isCorrect ? '判断准确 · 临床思路很稳' : '这道题踩坑了 · 看看核心依据'}
            </p>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {currentQ.explanation}
            </p>
            <div className="rounded-2xl bg-[#EEF5F4] dark:bg-[#132629] p-3.5 text-sm text-slate-900 dark:text-slate-100">
              <span className="font-semibold text-[#0E746D] dark:text-[#5EEAD4]">口诀：</span>
              {currentQ.mnemonic}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowTutorSheet(true)}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#EEF5F4] dark:bg-[#16292D] text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] hover:bg-[#DFEEEC] dark:hover:bg-[#1E373C] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  <span>还是不懂 · 请带教点拨</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(savedQIds[answerKey])}
                  onClick={() => {
                    onSaveAsFlashcard({
                      subject: activeCase.subject,
                      chapter: `${activeCase.department} · A3/A4病例`,
                      front: `${activeCase.title}：${currentQ.stem}`,
                      back: `${currentQ.options[currentQ.correctIndex]}。${currentQ.explanation}`,
                      mnemonic: currentQ.mnemonic,
                      linkNote: `关键题眼：${activeCase.keyClues.join('、')}`,
                      source: 'mistake',
                      verificationStatus: 'user-verified',
                    });
                    setSavedQIds((prev) => ({ ...prev, [answerKey]: true }));
                  }}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                >
                  {savedQIds[answerKey]
                    ? '已收进闪卡'
                    : activeCase.source === 'ai'
                    ? '我已核对 · 收进闪卡'
                    : '收进闪卡'}
                </button>
              </div>

              {questionIdx < activeCase.questions.length - 1 && (
                <button
                  type="button"
                  onClick={() => setQuestionIdx((idx) => idx + 1)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>下一小题</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Modal 1: On-Demand AI Case Generator */}
      {showGenerateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="AI 换新病例"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 modal-safe-backdrop"
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 sheet-safe-bottom sm:pb-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">
                AI 命制新 A3/A4 病例
              </h2>
              <button
                type="button"
                onClick={() => setShowGenerateModal(false)}
                aria-label="关闭窗口"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGenerateCase} className="space-y-4">
              <div>
                <label
                  htmlFor="modal-case-topic"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  输入想特训的疾病主题
                </label>
                <input
                  id="modal-case-topic"
                  type="text"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="例如：急性心肌梗死、有机磷农药中毒"
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
                <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                  仅输入疾病主题或考点名称，请勿包含真实患者隐私信息。
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {TOPIC_SUGGESTIONS.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => setCustomTopic(topic)}
                    className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-[#EEF5F4] dark:hover:bg-[#16292D] hover:text-[#0E746D] dark:hover:text-[#5EEAD4]"
                  >
                    {topic}
                  </button>
                ))}
              </div>

              {genError && (
                <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
                  {genError}
                </p>
              )}

              <button
                type="submit"
                disabled={generatingCase}
                className="w-full min-h-[46px] rounded-xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58] disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                {generatingCase && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{generatingCase ? '正在命制病例...' : '开始生成病例串题'}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: On-Demand Socratic Preceptor Bottom Sheet */}
      {showTutorSheet && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="带教点拨"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 modal-safe-backdrop"
        >
          <div className="w-full sm:max-w-lg max-h-[82vh] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 p-5 sheet-safe-bottom sm:pb-5 flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                  带教点拨 · 第 {questionIdx + 1} 题
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  挑一个快捷追问，或直接问你卡壳的选项
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTutorSheet(false)}
                aria-label="关闭带教点拨"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Starter Prompts */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[
                '带我圈出这题最关键的题眼',
                '为什么不能选其他干扰项？',
                '直接讲透再给一句口诀',
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={chatLoading}
                  onClick={() => askTutor(q)}
                  className="min-h-[36px] px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-[#EEF5F4] dark:hover:bg-[#16292D] hover:text-[#0E746D] dark:hover:text-[#5EEAD4] transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Messages */}
            <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto min-h-[160px] max-h-[42vh] pr-1">
              {chatHistory.length === 0 ? (
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0E161A] p-4 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  点上面的快捷按钮，或告诉我你纠结哪两个选项，我只用几句话帮你把临床逻辑点透。
                </div>
              ) : (
                chatHistory.map((msg, i) => (
                  <div
                    key={i}
                    className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#0E746D] text-white ml-8'
                        : 'bg-slate-100 dark:bg-slate-800/90 text-slate-800 dark:text-slate-200 mr-4'
                    }`}
                  >
                    {msg.content}
                  </div>
                ))
              )}
              {chatLoading && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>带教老师正在整理思路...</span>
                </div>
              )}
              {chatError && (
                <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
                  {chatError}
                </p>
              )}
            </div>

            {/* Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                askTutor(chatInput);
              }}
              className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2"
            >
              <label htmlFor="case-tutor-sheet-input" className="sr-only">
                向带教老师提问
              </label>
              <input
                id="case-tutor-sheet-input"
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="输入你纠结的指标或选项..."
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={chatLoading || !chatInput.trim()}
                aria-label="发送追问"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-[#0E746D] text-white flex items-center justify-center hover:bg-[#0B5E58] disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
