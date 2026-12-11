import React, { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MISTAKE_SAMPLES } from '../data/nursingSeed';
import { detectPatientPrivacyRisk } from '../schemas/aiSchemas';
import type { MistakeRecord, NursingSubject } from '../types/study';
import { apiFetch } from '../utils/apiClient';

interface MistakeLabViewProps {
  mistakes: MistakeRecord[];
  onAddMistake: (
    record: Omit<MistakeRecord, 'id' | 'createdAt' | 'mastered' | 'addedToDeck'>
  ) => MistakeRecord;
  onConvertToCard: (mistakeId: string) => void;
  onToggleMastered: (mistakeId: string) => void;
  onDeleteMistake: (mistakeId: string) => void;
  onOpenSettings?: () => void;
}

export const MistakeLabView: React.FC<MistakeLabViewProps> = ({
  mistakes,
  onAddMistake,
  onConvertToCard,
  onToggleMastered,
  onDeleteMistake,
  onOpenSettings,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [textInput, setTextInput] = useState('');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string>('image/jpeg');
  const [imagePrivacyConfirmed, setImagePrivacyConfirmed] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [needAuthPrompt, setNeedAuthPrompt] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(mistakes[0]?.id ?? '');
  const [showFourSubject, setShowFourSubject] = useState(false);

  const selectedMistake =
    mistakes.find((m) => m.id === selectedId) ?? mistakes[0] ?? null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    if (!file.type.startsWith('image/')) {
      setErrorMsg('请选择图片格式的题目截图或纸质书照片。');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setImagePreview(result);
      setImagePrivacyConfirmed(false);
      const commaIdx = result.indexOf(',');
      if (commaIdx !== -1) {
        setImageBase64(result.slice(commaIdx + 1));
        setImageMime(file.type || 'image/jpeg');
      }
    };
    reader.readAsDataURL(file);
  };

  const clearImage = () => {
    setImagePreview(null);
    setImageBase64(null);
    setImagePrivacyConfirmed(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNeedAuthPrompt(false);
    if (!textInput.trim() && !imageBase64) {
      setErrorMsg('请先拍一张题目照片，或粘贴题干文字。');
      return;
    }
    if (imageBase64 && !imagePrivacyConfirmed) {
      setErrorMsg('请先勾选确认所选照片不含真实患者隐私信息。');
      return;
    }
    const privacyCheck = detectPatientPrivacyRisk(textInput);
    if (privacyCheck.hasRisk) {
      setErrorMsg(privacyCheck.reason || '检测到疑似真实患者隐私信息，请删除后再提交。');
      return;
    }

    setAnalyzing(true);
    try {
      const res = await apiFetch('/api/ai/analyze-mistake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textInput.trim(),
          imageBase64: imageBase64 ?? undefined,
          imageMimeType: imageMime,
          privacyConfirmed: imageBase64 ? imagePrivacyConfirmed : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'AUTH_REQUIRED') {
          setNeedAuthPrompt(true);
        }
        throw new Error(data.error || '题目拆解失败，请稍后重试。');
      }

      const created = onAddMistake({
        title: data.title,
        subject: data.subject as NursingSubject,
        chapter: data.chapter,
        questionExtract: data.questionExtract,
        correctAnswer: data.correctAnswer,
        trapAnalysis: data.trapAnalysis,
        fourSubjectLink: data.fourSubjectLink,
        mnemonic: data.mnemonic,
        flashcardFront: data.flashcardFront,
        flashcardBack: data.flashcardBack,
        verificationStatus: 'ai-unverified',
      });

      setSelectedId(created.id);
      setShowFourSubject(false);
      setTextInput('');
      clearImage();
      if (typeof data.privacyWarning === 'string' && data.privacyWarning.trim()) {
        setErrorMsg(data.privacyWarning);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '分析失败，请检查网络或稍后再试。');
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-50">
          拍题拆解
        </h1>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          不管做对做错，拍照或贴题干直接看答案、记口诀，按需展开四科串联
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Snap / Paste Form + History */}
        <div className="lg:col-span-5 space-y-5">
          <form
            onSubmit={handleAnalyze}
            className="rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
          >
            {/* On-demand Camera capture + Android System Photo Picker (zero broad storage permissions) */}
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileChange}
                className="sr-only"
                id="snap-question-camera"
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="sr-only"
                id="snap-question-gallery"
              />
              {imagePreview ? (
                <div className="space-y-2">
                  <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                    <img
                      src={imagePreview}
                      alt="已上传的题目照片预览"
                      className="w-full max-h-48 object-contain"
                    />
                    <button
                      type="button"
                      onClick={clearImage}
                      aria-label="移除已选照片"
                      className="absolute top-2 right-2 min-h-[36px] min-w-[36px] rounded-xl bg-slate-900/75 text-white flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <label className="flex items-start gap-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={imagePrivacyConfirmed}
                      onChange={(e) => {
                        setImagePrivacyConfirmed(e.target.checked);
                        setErrorMsg('');
                      }}
                      className="mt-0.5 h-4 w-4 accent-[#0E746D] shrink-0"
                    />
                    <span>
                      我已人工核对所选照片不含真实患者姓名、住院号、床号、身份证号或手机号（服务端将先做本地 OCR 预检，手写或模糊扫描件无法保证自动识别全部隐私）
                    </span>
                  </label>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[52px] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0E161A] hover:border-[#0E746D] px-3 py-2.5 flex items-center justify-center gap-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
                    <span>拍照识题</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="min-h-[52px] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0E161A] hover:border-[#0E746D] px-3 py-2.5 flex items-center justify-center gap-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
                    <span>相册选图</span>
                  </button>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="snap-question-text"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                或粘贴题干文字
              </label>
              <textarea
                id="snap-question-text"
                rows={4}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="把刷题 App 或讲义里的题目直接复制粘贴到这里..."
                className="mt-1.5 w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] p-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                请勿上传含真实患者姓名、住院号、身份证号或手机号的病历照片或文字。
              </p>
            </div>

            {/* Quick sample fills */}
            <div className="space-y-1.5">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                快速填入高频真题试一试：
              </span>
              <div className="flex flex-wrap gap-1.5">
                {MISTAKE_SAMPLES.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setTextInput(sample.text);
                      setErrorMsg('');
                    }}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-[#EEF5F4] dark:hover:bg-[#16292D] hover:text-[#0E746D] dark:hover:text-[#5EEAD4] transition-colors"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            {errorMsg && (
              <div role="alert" className="space-y-1.5">
                <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                  {errorMsg}
                </p>
                {needAuthPrompt && onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] underline"
                  >
                    立即打开设置输入邀请码
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={analyzing}
              className="w-full min-h-[46px] rounded-xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58] disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2"
            >
              {analyzing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{analyzing ? '正在拆解考点...' : '立即拆解本题'}</span>
            </button>
          </form>

          {/* Compact History List */}
          <div className="rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                拍题记录
              </h2>
              <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                {mistakes.length} 题
              </span>
            </div>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
              {mistakes.map((item) => {
                const active = selectedMistake?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setShowFourSubject(false);
                    }}
                    className={`w-full text-left py-3 px-2.5 rounded-xl transition-colors ${
                      active
                        ? 'bg-[#EEF5F4] dark:bg-[#132629]'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {item.subject} · {item.chapter}
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          item.mastered
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.mastered ? '已掌握' : '待复习'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                      {item.title}
                    </p>
                  </button>
                );
              })}
              {mistakes.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-400">
                  还没有拍题记录，拍一张或粘贴第一道题试试。
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Right: Scannable Solution Card */}
        <div className="lg:col-span-7">
          {selectedMistake ? (
            <article className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-7 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                      {selectedMistake.subject}
                    </span>{' '}
                    · {selectedMistake.chapter} ·{' '}
                    <span
                      className={
                        selectedMistake.verificationStatus === 'ai-unverified'
                          ? 'text-amber-700 dark:text-amber-400 font-medium'
                          : ''
                      }
                    >
                      {selectedMistake.verificationStatus === 'ai-unverified'
                        ? 'AI 生成 · 待核对'
                        : selectedMistake.verificationStatus === 'user-verified'
                        ? '已核对'
                        : '内置示例'}
                    </span>
                  </p>
                  <h2 className="mt-1.5 text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50">
                    {selectedMistake.title}
                  </h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleMastered(selectedMistake.id)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                      selectedMistake.mastered
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {selectedMistake.mastered ? '已掌握' : '标记掌握'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteMistake(selectedMistake.id)}
                    aria-label={`删除记录 ${selectedMistake.title}`}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 1. Core Answer & Key Trap Upfront */}
              <div className="rounded-2xl bg-slate-50 dark:bg-[#0E161A] p-4 space-y-2.5">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-50 leading-relaxed">
                  答案与依据：{selectedMistake.correctAnswer}
                </p>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {selectedMistake.questionExtract}
                </p>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                  排错与避坑要点
                </h3>
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {selectedMistake.trapAnalysis}
                </p>
              </div>

              {/* 2. Mnemonic + Explicit Verification Gate before FSRS Commit */}
              <div className="rounded-2xl bg-[#EEF5F4] dark:bg-[#132629] p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4]">
                      记忆口诀
                    </p>
                    <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                      {selectedMistake.mnemonic}
                    </p>
                  </div>

                  {selectedMistake.addedToDeck ? (
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      <span>已核对并收进闪卡</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onConvertToCard(selectedMistake.id)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {selectedMistake.verificationStatus === 'ai-unverified'
                          ? '我已核对 · 收进抗遗忘闪卡'
                          : '收进抗遗忘闪卡'}
                      </span>
                    </button>
                  )}
                </div>
                {selectedMistake.verificationStatus === 'ai-unverified' && !selectedMistake.addedToDeck && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                    AI 拆解供备考辅助，收进长期复习队列前请对照人卫教材核对关键数值与护理禁忌。
                  </p>
                )}
              </div>

              {/* 3. Collapsible 4-Subject Chain (Expandable on demand!) */}
              <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setShowFourSubject((prev) => !prev)}
                  aria-expanded={showFourSubject}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0F181C] hover:bg-slate-100 dark:hover:bg-slate-800/80 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div>
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      一题串四科 · 疾病思维闭环
                    </span>
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                      {showFourSubject ? '点击收起' : '展开看四科关联'}
                    </span>
                  </div>
                  {showFourSubject ? (
                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                  )}
                </button>

                {showFourSubject && (
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      {
                        index: '01',
                        name: '基础知识',
                        sub: '病因机制',
                        content: selectedMistake.fourSubjectLink.basic,
                      },
                      {
                        index: '02',
                        name: '相关专业知识',
                        sub: '检查与用药',
                        content: selectedMistake.fourSubjectLink.related,
                      },
                      {
                        index: '03',
                        name: '专业知识',
                        sub: '表现与护理',
                        content: selectedMistake.fourSubjectLink.professional,
                      },
                      {
                        index: '04',
                        name: '专业实践能力',
                        sub: '实操红线',
                        content: selectedMistake.fourSubjectLink.practice,
                      },
                    ].map((node) => (
                      <div
                        key={node.index}
                        className="rounded-2xl bg-[#F6F9F9] dark:bg-[#0F1B1F] border border-slate-200/70 dark:border-slate-800 p-3.5"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4]">
                            {node.index}. {node.name}
                          </span>
                          <span className="text-[11px] text-slate-400">{node.sub}</span>
                        </div>
                        <p className="mt-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                          {node.content}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </article>
          ) : (
            <div className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-10 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                在左侧选择一道历史题目，或拍一张新题开始拆解。
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
