import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Headphones,
  Loader2,
  Pause,
  Play,
  Plus,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { detectPatientPrivacyRisk } from '../schemas/aiSchemas';
import type { PodcastEpisode } from '../types/study';
import { apiFetch } from '../utils/apiClient';

interface PodcastViewProps {
  episodes: PodcastEpisode[];
  onAddPodcast: (episode: Omit<PodcastEpisode, 'id' | 'source'>) => PodcastEpisode;
  onMarkListened: (episodeId: string) => void;
  onClose?: () => void;
  onOpenSettings?: () => void;
}

const SPEEDS = [0.85, 1, 1.25, 1.5];

export const PodcastView: React.FC<PodcastViewProps> = ({
  episodes,
  onAddPodcast,
  onMarkListened,
  onClose,
  onOpenSettings,
}) => {
  const [selectedId, setSelectedId] = useState<string>(episodes[0]?.id ?? '');
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  // Offline Web Speech playback state (primary, zero-network, zero-VPN)
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(-1);
  const speakingRef = useRef(false);

  // Optional Cloud Dual-Speaker TTS cache per episode
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [synthesizing, setSynthesizing] = useState(false);
  const [ttsError, setTtsError] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Collapsible custom topic generator
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [topicInput, setTopicInput] = useState('');
  const [generatingScript, setGeneratingScript] = useState(false);
  const [scriptError, setScriptError] = useState('');

  const episode = episodes.find((e) => e.id === selectedId) ?? episodes[0];

  const stopSpeech = () => {
    speakingRef.current = false;
    setIsSpeaking(false);
    setActiveLineIdx(-1);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const handleSelectEpisode = (id: string) => {
    stopSpeech();
    setSelectedId(id);
    setTtsError('');
  };

  const playOfflineLine = (idx: number, ep: PodcastEpisode) => {
    if (!speakingRef.current || idx >= ep.lines.length) {
      speakingRef.current = false;
      setIsSpeaking(false);
      setActiveLineIdx(-1);
      if (idx >= ep.lines.length) {
        onMarkListened(ep.id);
      }
      return;
    }
    setActiveLineIdx(idx);
    const line = ep.lines[idx];
    const utter = new SpeechSynthesisUtterance(line.text);
    utter.lang = 'zh-CN';
    utter.rate = playbackRate;
    utter.pitch = line.speaker.includes('林') ? 0.94 : 1.12;
    utter.onend = () => {
      if (speakingRef.current) {
        playOfflineLine(idx + 1, ep);
      }
    };
    utter.onerror = () => {
      speakingRef.current = false;
      setIsSpeaking(false);
      setActiveLineIdx(-1);
    };
    window.speechSynthesis.speak(utter);
  };

  const toggleOfflinePlay = () => {
    if (!episode) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setTtsError('当前浏览器暂不支持离线语音朗读。');
      return;
    }
    if (isSpeaking) {
      stopSpeech();
      return;
    }
    window.speechSynthesis.cancel();
    speakingRef.current = true;
    setIsSpeaking(true);
    playOfflineLine(activeLineIdx >= 0 ? activeLineIdx : 0, episode);
  };

  const handleSynthesizeAiAudio = async () => {
    if (!episode) return;
    stopSpeech();
    setTtsError('');
    setSynthesizing(true);
    try {
      const res = await apiFetch('/api/ai/synthesize-podcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: episode.lines }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'AUTH_REQUIRED' && onOpenSettings) {
          onClose?.();
          onOpenSettings();
        }
        throw new Error(data.error || '当前未启用云端语音，请直接点「离线朗读」。');
      }
      const url = `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
      setAudioUrls((prev) => ({ ...prev, [episode.id]: url }));
      onMarkListened(episode.id);
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : '云端语音暂不可用，请使用离线朗读。');
    } finally {
      setSynthesizing(false);
    }
  };

  const handleGenerateEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    setScriptError('');
    if (!topicInput.trim()) {
      setScriptError('请输入考点主题，例如：脑出血与脑梗死鉴别、肺结核用药口诀。');
      return;
    }
    const privacyCheck = detectPatientPrivacyRisk(topicInput);
    if (privacyCheck.hasRisk) {
      setScriptError(privacyCheck.reason || '请勿输入真实患者隐私信息。');
      return;
    }
    setGeneratingScript(true);
    try {
      const res = await apiFetch('/api/ai/generate-podcast-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: topicInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'AUTH_REQUIRED' && onOpenSettings) {
          onClose?.();
          onOpenSettings();
        }
        throw new Error(data.error || '串讲脚本生成失败，请稍后再试。');
      }
      const created = onAddPodcast(data);
      setTopicInput('');
      setShowCustomForm(false);
      handleSelectEpisode(created.id);
    } catch (err) {
      setScriptError(err instanceof Error ? err.message : '脚本生成失败，请稍后再试。');
    } finally {
      setGeneratingScript(false);
    }
  };

  if (!episode) return null;

  const synthesizedUrl = audioUrls[episode.id];

  return (
    <div className="flex flex-col max-h-[86vh] sm:max-h-[84vh]">
      {/* Sticky Drawer Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#EEF5F4] dark:bg-[#132629] text-[#0E746D] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
            <Headphones className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-50 truncate">
              耳边听学
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              下夜班、坐地铁戴耳机听 · 支持离线朗读
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowCustomForm((v) => !v)}
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#0E746D] inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>定制主题</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                onClose();
              }}
              aria-label="关闭耳边听学"
              className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="overflow-y-auto px-5 py-4 space-y-4">
        {/* Optional Collapsible Custom Script Generator */}
        {showCustomForm && (
          <form
            onSubmit={handleGenerateEpisode}
            className="rounded-2xl bg-slate-50 dark:bg-[#0E161A] border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5"
          >
            <div className="flex flex-col sm:flex-row gap-2">
              <label htmlFor="audio-drawer-topic" className="sr-only">
                输入考点生成耳边串讲
              </label>
              <input
                id="audio-drawer-topic"
                type="text"
                value={topicInput}
                onChange={(e) => setTopicInput(e.target.value)}
                placeholder="输入想听的考点（如：血气分析、肺结核用药）"
                className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={generatingScript}
                className="min-h-[42px] px-4 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {generatingScript && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>{generatingScript ? '编排中...' : '生成串讲'}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              仅输入复习考点或脱敏讲义，请勿输入真实患者姓名、住院号或手机号。
            </p>
            {scriptError && (
              <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
                {scriptError}
              </p>
            )}
          </form>
        )}

        {/* Horizontal Episode Switcher */}
        <div
          role="tablist"
          aria-label="选择串讲期数"
          className="flex items-center gap-2 overflow-x-auto max-w-full pb-1"
        >
          {episodes.map((ep) => {
            const active = ep.id === episode.id;
            return (
              <button
                key={ep.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectEpisode(ep.id)}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                {ep.listened && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {ep.title.slice(0, 14)}
                  {ep.title.length > 14 ? '…' : ''}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Episode Player */}
        <div className="rounded-2xl bg-[#F6F9F9] dark:bg-[#0E161A] border border-slate-200/70 dark:border-slate-800 p-4 space-y-3.5">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                {episode.subject}
              </span>{' '}
              · {episode.durationLabel}
              {episode.source === 'ai' && (
                <>
                  {' · '}
                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                    AI 编排 · 请对照教材核对
                  </span>
                </>
              )}
            </p>
            <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-slate-50">
              {episode.title}
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {episode.summary}
            </p>
          </div>

          {/* Controls: Offline TTS is primary */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleOfflinePlay}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58] inline-flex items-center gap-2 whitespace-nowrap"
            >
              {isSpeaking ? (
                <>
                  <Pause className="w-4 h-4" aria-hidden="true" />
                  <span>暂停朗读</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>离线朗读</span>
                </>
              )}
            </button>

            {isSpeaking && (
              <button
                type="button"
                onClick={stopSpeech}
                aria-label="停止朗读"
                className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                <span>停止</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSynthesizeAiAudio}
              disabled={synthesizing}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] text-slate-700 dark:text-slate-200 text-xs font-medium hover:border-[#0E746D] disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {synthesizing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
              )}
              <span>{synthesizing ? '合成中...' : 'AI 双人语音'}</span>
            </button>

            <div
              role="group"
              aria-label="播放倍速"
              className="ml-auto inline-flex items-center gap-0.5 p-1 rounded-xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800"
            >
              {SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackRate(spd)}
                  className={`min-h-[32px] px-2 rounded-lg font-mono-num text-xs font-medium transition-colors ${
                    playbackRate === spd
                      ? 'bg-[#EEF5F4] dark:bg-[#16292D] text-[#0E746D] dark:text-[#5EEAD4]'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {ttsError && (
            <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-400">
              {ttsError}
            </p>
          )}

          {synthesizedUrl && (
            <div className="rounded-xl bg-[#EEF5F4] dark:bg-[#132629] p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>AI 双人语音已就绪</span>
              </div>
              <audio
                ref={audioRef}
                controls
                src={synthesizedUrl}
                onEnded={() => onMarkListened(episode.id)}
                className="w-full h-9"
              />
            </div>
          )}
        </div>

        {/* 3 Key Takeaways */}
        <div className="rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/70 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              本期必背 3 条结论
            </h4>
            {!episode.listened && (
              <button
                type="button"
                onClick={() => onMarkListened(episode.id)}
                className="text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] min-h-[32px] px-2"
              >
                标记已听完
              </button>
            )}
          </div>
          <ul className="mt-2 space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
            {episode.keyTakeaways.map((point, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="font-mono-num font-semibold text-[#0E746D] dark:text-[#5EEAD4]">
                  0{idx + 1}.
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Synced Dialogue Transcript */}
        <div className="space-y-2 pb-2">
          <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            同步讲稿
          </h4>
          {episode.lines.map((line, idx) => {
            const isSenior = line.speaker.includes('林');
            const isCurrent = activeLineIdx === idx;
            return (
              <div
                key={idx}
                className={`rounded-2xl p-3 transition-colors border ${
                  isCurrent
                    ? 'bg-[#EEF5F4] dark:bg-[#132928] border-[#0E746D]'
                    : 'bg-white dark:bg-[#0F171B] border-slate-100 dark:border-slate-800/80'
                }`}
              >
                <p
                  className={`text-xs font-semibold ${
                    isSenior
                      ? 'text-[#0E746D] dark:text-[#5EEAD4]'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {line.speaker}
                </p>
                <p className="mt-0.5 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                  {line.text}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
