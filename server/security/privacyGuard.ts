import { detectPatientPrivacyRiskInValues } from '../../src/schemas/aiSchemas.ts';

export interface PrivacyCheckResult {
  hasRisk: boolean;
  reason?: string;
}

export function checkAnalyzeMistakePrivacy(data: { text?: string }): PrivacyCheckResult {
  return detectPatientPrivacyRiskInValues([data.text]);
}

export function checkGenerateCardsPrivacy(data: {
  notes?: string;
  fileName?: string;
}): PrivacyCheckResult {
  return detectPatientPrivacyRiskInValues([data.notes, data.fileName]);
}

export function checkExtractedTextPrivacy(extractedText: string): PrivacyCheckResult {
  const risk = detectPatientPrivacyRiskInValues([extractedText]);
  if (!risk.hasRisk) return { hasRisk: false };
  return {
    hasRisk: true,
    reason: `提取的文件内容中${risk.reason ?? '检测到疑似真实患者隐私信息，已拦截并未继续处理。'}`,
  };
}

export function checkImagePrecheckPrivacy(extractedText: string): PrivacyCheckResult {
  const risk = detectPatientPrivacyRiskInValues([extractedText]);
  if (!risk.hasRisk) return { hasRisk: false };
  return {
    hasRisk: true,
    reason: `图片本地预检中${risk.reason ?? '检测到疑似真实患者隐私信息，已在发送给外部 AI 前拦截。'}`,
  };
}

export function checkAnalyzeMistakeOutputPrivacy(data: {
  title?: string;
  chapter?: string;
  questionExtract?: string;
  correctAnswer?: string;
  trapAnalysis?: string;
  fourSubjectLink?: {
    basic?: string;
    related?: string;
    professional?: string;
    practice?: string;
  };
  mnemonic?: string;
  flashcardFront?: string;
  flashcardBack?: string;
}): PrivacyCheckResult {
  const risk = detectPatientPrivacyRiskInValues([
    data.title,
    data.chapter,
    data.questionExtract,
    data.correctAnswer,
    data.trapAnalysis,
    data.fourSubjectLink?.basic,
    data.fourSubjectLink?.related,
    data.fourSubjectLink?.professional,
    data.fourSubjectLink?.practice,
    data.mnemonic,
    data.flashcardFront,
    data.flashcardBack,
  ]);
  if (!risk.hasRisk) return { hasRisk: false };
  return {
    hasRisk: true,
    reason: `识别出的题目内容中${risk.reason ?? '检测到疑似真实患者隐私信息，已拦截以防写入本地学习记录。'}`,
  };
}

export function checkGeneratedCardsOutputPrivacy(
  cards: Array<{
    chapter?: string;
    front?: string;
    back?: string;
    mnemonic?: string;
    linkNote?: string;
  }>
): PrivacyCheckResult {
  const values: Array<string | undefined> = [];
  for (const card of cards) {
    values.push(card.chapter, card.front, card.back, card.mnemonic, card.linkNote);
  }
  const risk = detectPatientPrivacyRiskInValues(values);
  if (!risk.hasRisk) return { hasRisk: false };
  return {
    hasRisk: true,
    reason: `提取生成的卡片内容中${risk.reason ?? '检测到疑似真实患者隐私信息，已拦截并未返回。'}`,
  };
}

export function checkCaseTutorPrivacy(data: {
  caseVignette?: string;
  questionStem?: string;
  options?: string[];
  correctOption?: string;
  selectedOption?: string;
  userMessage?: string;
  history?: Array<{ content?: string }>;
}): PrivacyCheckResult {
  const values: Array<string | undefined> = [
    data.caseVignette,
    data.questionStem,
    data.correctOption,
    data.selectedOption,
    data.userMessage,
    ...(data.options ?? []),
    ...(data.history ?? []).map((m) => m.content),
  ];
  return detectPatientPrivacyRiskInValues(values);
}

export function checkGenerateCasePrivacy(data: { topic?: string }): PrivacyCheckResult {
  return detectPatientPrivacyRiskInValues([data.topic]);
}

export function checkPodcastScriptPrivacy(data: {
  topic?: string;
  notes?: string;
}): PrivacyCheckResult {
  return detectPatientPrivacyRiskInValues([data.topic, data.notes]);
}

export function checkDraftKnowledgePrivacy(data: {
  topicOrNote?: string;
  chapterHint?: string;
}): PrivacyCheckResult {
  return detectPatientPrivacyRiskInValues([data.topicOrNote, data.chapterHint]);
}

export function checkSynthesizePodcastPrivacy(
  lines: Array<{ speaker?: string; text?: string }>
): PrivacyCheckResult {
  const values: Array<string | undefined> = [];
  for (const line of lines) {
    values.push(line.speaker, line.text);
  }
  return detectPatientPrivacyRiskInValues(values);
}
