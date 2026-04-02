import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { decisionTypes, riskLevels } from '../constants.js';
import { sanitizeSensitiveData } from '../lib/masking.js';

const riskOrder = {
  [riskLevels.LOW]: 1,
  [riskLevels.MEDIUM]: 2,
  [riskLevels.HIGH]: 3,
  [riskLevels.CRITICAL]: 4
};

const decisionOrder = {
  [decisionTypes.PASS]: 1,
  [decisionTypes.MANUAL]: 2,
  [decisionTypes.REJECT]: 3
};

function normalizeRiskLevel(value, fallback = riskLevels.MEDIUM) {
  const normalized = String(value ?? '').trim().toUpperCase();
  return riskOrder[normalized] ? normalized : fallback;
}

function normalizeDecision(value, fallback = decisionTypes.MANUAL) {
  const normalized = String(value ?? '').trim().toLowerCase();
  return decisionOrder[normalized] ? normalized : fallback;
}

function chooseHigherRisk(left, right) {
  return (riskOrder[right] ?? 0) > (riskOrder[left] ?? 0) ? right : left;
}

function chooseStricterDecision(left, right) {
  return (decisionOrder[right] ?? 0) > (decisionOrder[left] ?? 0) ? right : left;
}

function buildFallbackAnalysis(status, reason, defaults = {}) {
  return {
    provider: 'kimi',
    status,
    summary: reason,
    confidence: null,
    suggestedRiskLevel: defaults.riskLevel ?? riskLevels.MEDIUM,
    suggestedDecision: defaults.decision ?? decisionTypes.MANUAL,
    keyRisks: [],
    recommendations: [],
    rawText: null
  };
}

function summarizeInvoices(invoices) {
  return invoices.map((invoice) => ({
    invoiceType: invoice.invoiceType,
    invoiceDate: invoice.invoiceDate,
    totalAmount: invoice.totalAmount,
    purchaserName: invoice.purchaserName,
    sellerName: invoice.sellerName,
    verifyStatus: invoice.verifyStatus,
    ocrConfidence: invoice.ocrResult?.confidence ?? null,
    ocrRequiresReview: invoice.ocrResult?.requiresReview ?? false,
    ocrReviewReasons: invoice.ocrResult?.reviewReasons ?? []
  }));
}

function summarizeItems(items) {
  return items.map((item) => ({
    seqNo: item.seqNo,
    category: item.category,
    subCategory: item.subCategory,
    amount: item.amount,
    expenseDate: item.expenseDate,
    description: item.description,
    startPlace: item.startPlace,
    endPlace: item.endPlace,
    metadata: item.metadata ?? {}
  }));
}

function buildReviewPrompt({ expense, ruleReview }) {
  const context = sanitizeSensitiveData({
    expense: {
      expenseNo: expense.expenseNo,
      expenseType: expense.expenseType,
      expenseDate: expense.expenseDate,
      totalAmount: expense.totalAmount,
      invoiceAmount: expense.invoiceAmount,
      currency: expense.currency,
      projectName: expense.projectName,
      deptName: expense.deptName,
      remark: expense.remark,
      status: expense.status
    },
    items: summarizeItems(expense.items),
    invoices: summarizeInvoices(expense.invoices),
    ruleReview
  });

  return [
    {
      role: 'system',
      content:
        '你是市政设计院报销合规审核助手。你只能基于提供的业务数据和规则审核结果输出结论，不允许编造缺失事实。你需要补充语义层面的风险判断、人工复核重点和简洁摘要。输出必须是 JSON 对象。'
    },
    {
      role: 'user',
      content: [
        '请根据以下报销数据生成 AI 审核补充意见。',
        '要求：',
        '1. 输出严格 JSON。',
        '2. suggestedRiskLevel 只能是 LOW、MEDIUM、HIGH、CRITICAL。',
        '3. suggestedDecision 只能是 pass、manual、reject。',
        '4. confidence 为 0 到 1 的数字。',
        '5. keyRisks 是数组，每项包含 title、level、detail、recommendation。',
        '6. recommendations 是字符串数组，给出可执行复核建议。',
        '7. 如果规则审核已经给出强风险，不要弱化它；如有额外怀疑点，可以提高风险等级或建议人工复核。',
        'JSON 格式如下：',
        '{"summary":"...","suggestedRiskLevel":"MEDIUM","suggestedDecision":"manual","confidence":0.82,"keyRisks":[{"title":"...","level":"HIGH","detail":"...","recommendation":"..."}],"recommendations":["..."]}',
        '业务数据如下：',
        JSON.stringify(context)
      ].join('\n')
    }
  ];
}

function parseJsonObject(text) {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error('Kimi 返回内容不是合法 JSON');
  }
}

function normalizeKeyRisks(keyRisks = [], fallbackRiskLevel = riskLevels.MEDIUM) {
  return (Array.isArray(keyRisks) ? keyRisks : [])
    .map((item, index) => ({
      title: String(item?.title ?? `风险点 ${index + 1}`).trim(),
      level: normalizeRiskLevel(item?.level, fallbackRiskLevel),
      detail: String(item?.detail ?? '').trim(),
      recommendation: String(item?.recommendation ?? '').trim()
    }))
    .filter((item) => item.title || item.detail);
}

function normalizeRecommendations(value) {
  return (Array.isArray(value) ? value : [])
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
}

export function mergeReviewDecision(ruleDecision, llmDecision) {
  return chooseStricterDecision(ruleDecision, llmDecision);
}

export function mergeReviewRisk(ruleRiskLevel, llmRiskLevel) {
  return chooseHigherRisk(ruleRiskLevel, llmRiskLevel);
}

export async function analyzeExpenseWithKimi({ expense, ruleReview }) {
  if (!config.llmEnabled || !config.kimiApiKey) {
    return buildFallbackAnalysis('disabled', '未配置 Kimi API Key，当前仅执行规则审核。', {
      decision: ruleReview.decision,
      riskLevel: ruleReview.riskLevel
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.kimiTimeoutMs);

  try {
    const response = await fetch(`${config.kimiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.kimiApiKey}`
      },
      body: JSON.stringify({
        model: config.kimiModel,
        messages: buildReviewPrompt({ expense, ruleReview }),
        max_completion_tokens: config.kimiMaxCompletionTokens,
        response_format: { type: 'json_object' },
        thinking: { type: 'disabled' },
        safety_identifier: createHash('sha256').update(`expense-review:${expense.id}:${expense.userId}`).digest('hex')
      }),
      signal: controller.signal
    });

    const payload = await response.json();
    if (!response.ok) {
      const errorMessage = payload?.error?.message ?? payload?.message ?? `Kimi API 调用失败: HTTP ${response.status}`;
      return buildFallbackAnalysis('error', errorMessage, {
        decision: ruleReview.decision,
        riskLevel: ruleReview.riskLevel
      });
    }

    const rawText = String(payload?.choices?.[0]?.message?.content ?? '').trim();
    if (!rawText) {
      return buildFallbackAnalysis('empty', 'Kimi 未返回有效内容，已回退到规则审核。', {
        decision: ruleReview.decision,
        riskLevel: ruleReview.riskLevel
      });
    }

    const parsed = parseJsonObject(rawText);
    const suggestedRiskLevel = normalizeRiskLevel(parsed?.suggestedRiskLevel, ruleReview.riskLevel);
    const suggestedDecision = normalizeDecision(parsed?.suggestedDecision, ruleReview.decision);
    const confidence = Number(parsed?.confidence);

    return {
      provider: 'kimi',
      status: 'success',
      model: payload?.model ?? config.kimiModel,
      summary: String(parsed?.summary ?? '').trim() || 'Kimi 已完成语义补充分析。',
      confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : null,
      suggestedRiskLevel,
      suggestedDecision,
      keyRisks: normalizeKeyRisks(parsed?.keyRisks, suggestedRiskLevel),
      recommendations: normalizeRecommendations(parsed?.recommendations),
      usage: payload?.usage ?? null,
      rawText
    };
  } catch (error) {
    const reason = error?.name === 'AbortError' ? `Kimi 调用超时，超过 ${config.kimiTimeoutMs}ms` : `Kimi 调用异常: ${error.message}`;
    return buildFallbackAnalysis('error', reason, {
      decision: ruleReview.decision,
      riskLevel: ruleReview.riskLevel
    });
  } finally {
    clearTimeout(timeout);
  }
}
