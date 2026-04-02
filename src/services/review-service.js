import { one, query, run } from '../db/database.js';
import { decisionTypes, riskLevels } from '../constants.js';
import { HttpError } from '../lib/http.js';
import { nowIso, roundCurrency, stringifyJson } from '../lib/utils.js';
import { getExpenseAggregate } from './expense-query-service.js';
import { getProjectBudgetByCategory, getProjectById, getUserById } from './reference-service.js';
import { analyzeExpenseWithKimi, mergeReviewDecision, mergeReviewRisk } from './llm-review-service.js';
import {
  entertainmentStandards,
  expertFeeStandards,
  getAccommodationLimit,
  getBudgetWarningLevel,
  getTransportViolation,
  isSensitiveExpense,
  scoreSeverity,
  travelStandards
} from '../rules/standards.js';

function createIssue(code, level, score, message, suggestion, scope = 'RULE') {
  return { code, level, score, message, suggestion, scope };
}

function severityWeight(level) {
  if (level === riskLevels.CRITICAL) {
    return 35;
  }
  if (level === riskLevels.HIGH) {
    return 20;
  }
  if (level === riskLevels.MEDIUM) {
    return 10;
  }
  return 5;
}

function decideOutcome(score, issues) {
  const hasCritical = issues.some((item) => item.level === riskLevels.CRITICAL);
  const highCount = issues.filter((item) => item.level === riskLevels.HIGH).length;
  if (hasCritical) {
    return decisionTypes.REJECT;
  }
  if (highCount >= 2 || score < 70) {
    return decisionTypes.MANUAL;
  }
  if (score >= 85) {
    return decisionTypes.PASS;
  }
  return decisionTypes.MANUAL;
}

function llmIssueCode(title, index) {
  const normalized = String(title ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return normalized ? `LLM_${normalized}` : `LLM_RISK_${index + 1}`;
}

function createLlmIssues(llmAnalysis) {
  return (llmAnalysis?.keyRisks ?? []).map((risk, index) =>
    createIssue(
      llmIssueCode(risk.title, index),
      risk.level,
      0,
      risk.detail || risk.title,
      risk.recommendation || '请结合原始单据人工复核。',
      'LLM'
    )
  );
}

function checkInvoiceRules(expense, invoice, issues) {
  if (!invoice) {
    issues.push(
      createIssue(
        'MISSING_INVOICE',
        riskLevels.HIGH,
        severityWeight(riskLevels.HIGH),
        '存在费用明细未关联发票。',
        '请先上传并关联合规发票。'
      )
    );
    return;
  }

  if (invoice.verifyStatus !== 2) {
    issues.push(
      createIssue(
        'INVOICE_VERIFY_FAILED',
        riskLevels.HIGH,
        severityWeight(riskLevels.HIGH),
        `发票 ${invoice.invoiceNumber} 验真未通过。`,
        '请更换发票或补充税局查验说明。'
      )
    );
  }

  if (invoice.purchaserName !== '市政设计院') {
    issues.push(
      createIssue(
        'INVOICE_TITLE_MISMATCH',
        riskLevels.HIGH,
        severityWeight(riskLevels.HIGH),
        `发票 ${invoice.invoiceNumber} 抬头与单位名称不一致。`,
        '请提供抬头正确的发票。'
      )
    );
  }

  if (invoice.purchaserTaxNo !== '91310101MA1FAKE998') {
    issues.push(
      createIssue(
        'INVOICE_TAXNO_MISMATCH',
        riskLevels.MEDIUM,
        severityWeight(riskLevels.MEDIUM),
        `发票 ${invoice.invoiceNumber} 购方税号与单位税号不匹配。`,
        '请核对购方税号或补充说明。'
      )
    );
  }

  if (new Date(invoice.invoiceDate).valueOf() < new Date(expense.expenseDate).valueOf() - 180 * 24 * 60 * 60 * 1000) {
    issues.push(
      createIssue(
        'INVOICE_OUTDATED',
        riskLevels.MEDIUM,
        severityWeight(riskLevels.MEDIUM),
        `发票 ${invoice.invoiceNumber} 距报销日期超过 180 天。`,
        '补充延期报销原因说明。'
      )
    );
  }

  if (expense.projectId) {
    const project = getProjectById(expense.projectId);
    if (project?.startDate && invoice.invoiceDate < project.startDate) {
      issues.push(
        createIssue(
          'INVOICE_BEFORE_PROJECT',
          riskLevels.HIGH,
          severityWeight(riskLevels.HIGH),
          `发票 ${invoice.invoiceNumber} 开票日期早于项目开始日期。`,
          '请确认费用是否属于该项目或更换项目归属。'
        )
      );
    }
  }

  const duplicate = query(
    `
      SELECT e.id, e.expense_no, e.status
      FROM expense_item ei
      JOIN expense e ON e.id = ei.expense_id
      WHERE ei.invoice_id = ? AND ei.expense_id <> ? AND e.status IN ('PENDING_APPROVAL', 'APPROVING', 'APPROVED', 'COMPLETED')
    `,
    [invoice.id, expense.id]
  )[0];
  if (duplicate) {
    issues.push(
      createIssue(
        'DUPLICATE_REIMBURSEMENT',
        riskLevels.CRITICAL,
        severityWeight(riskLevels.CRITICAL),
        `发票 ${invoice.invoiceNumber} 已在 ${duplicate.expense_no} 中报销。`,
        '不可重复报销，请更换发票或撤销重复单据。'
      )
    );
  }
}

function checkItemRules(expense, item, actor, issues) {
  const metadata = item.metadata ?? {};

  if (item.category === '住宿费') {
    const nights = Number(metadata.nights ?? 1);
    const limit = getAccommodationLimit(actor.rankLevel, metadata.cityClass ?? '其他城市', metadata);
    const amountPerNight = nights > 0 ? roundCurrency(item.amount / nights) : item.amount;
    if (amountPerNight > limit) {
      issues.push(
        createIssue(
          'HOTEL_STANDARD_EXCEEDED',
          amountPerNight > limit * 1.2 ? riskLevels.HIGH : riskLevels.MEDIUM,
          severityWeight(amountPerNight > limit * 1.2 ? riskLevels.HIGH : riskLevels.MEDIUM),
          `住宿费 ${amountPerNight} 元/晚，高于 ${metadata.cityClass ?? '其他城市'} ${actor.rankLevel} 标准 ${limit} 元/晚。`,
          '请补充超标原因或调整报销金额。'
        )
      );
    }
  }

  if (item.category === '交通费') {
    const violation = getTransportViolation(actor.rankLevel, metadata.transportType, metadata.seatClass);
    if (violation) {
      issues.push(
        createIssue(
          'TRANSPORT_STANDARD_VIOLATION',
          riskLevels.HIGH,
          severityWeight(riskLevels.HIGH),
          violation,
          '请更换合规舱位或补充升级出行的审批说明。'
        )
      );
    }
  }

  if (item.category === '伙食补助') {
    const days = Number(metadata.days ?? 1);
    const limit = days * travelStandards.mealAllowancePerDay;
    if (item.amount > limit) {
      issues.push(
        createIssue(
          'MEAL_ALLOWANCE_EXCEEDED',
          riskLevels.MEDIUM,
          severityWeight(riskLevels.MEDIUM),
          `伙食补助 ${item.amount} 元，超过 ${days} 天标准 ${limit} 元。`,
          '请按自然天数调整补助金额。'
        )
      );
    }
  }

  if (item.category === '公杂费') {
    const days = Number(metadata.days ?? 1);
    const limit = days * travelStandards.miscAllowancePerDay;
    if (item.amount > limit) {
      issues.push(
        createIssue(
          'MISC_ALLOWANCE_EXCEEDED',
          riskLevels.MEDIUM,
          severityWeight(riskLevels.MEDIUM),
          `公杂费 ${item.amount} 元，超过 ${days} 天标准 ${limit} 元。`,
          '请按规定标准调整金额。'
        )
      );
    }
  }

  if (item.category === '业务招待费') {
    const level = metadata.receptionLevel ?? '一般接待';
    const attendeeCount = Number(metadata.attendeeCount ?? 1);
    const internalCompanions = Number(metadata.internalCompanions ?? 0);
    const rule = entertainmentStandards[level] ?? entertainmentStandards['一般接待'];
    const limit = attendeeCount * rule.perPerson;

    if (item.amount > limit) {
      issues.push(
        createIssue(
          'ENTERTAINMENT_STANDARD_EXCEEDED',
          riskLevels.HIGH,
          severityWeight(riskLevels.HIGH),
          `${level} 报销 ${item.amount} 元，超过 ${attendeeCount} 人标准 ${limit} 元。`,
          '请补充接待名单并调整报销金额。'
        )
      );
    }
    if (level === '一般接待' && internalCompanions > rule.maxCompanions) {
      issues.push(
        createIssue(
          'ENTERTAINMENT_COMPANION_EXCEEDED',
          riskLevels.MEDIUM,
          severityWeight(riskLevels.MEDIUM),
          `一般接待陪餐人数 ${internalCompanions} 人，超过标准 ${rule.maxCompanions} 人。`,
          '请精简陪餐人数或补充特殊情况说明。'
        )
      );
    }
    if (metadata.hasAlcohol) {
      issues.push(
        createIssue(
          'ENTERTAINMENT_ALCOHOL',
          riskLevels.HIGH,
          severityWeight(riskLevels.HIGH),
          '业务招待费中标记存在烟酒消费。',
          '请剔除烟酒支出，保留合规招待费用。'
        )
      );
    }
  }

  if (item.category === '专家咨询费') {
    const level = metadata.expertLevel ?? '其他';
    const halfDays = Number(metadata.halfDays ?? 1);
    const limit = (expertFeeStandards[level] ?? expertFeeStandards['其他']) * halfDays;
    if (item.amount > limit) {
      issues.push(
        createIssue(
          'EXPERT_FEE_EXCEEDED',
          riskLevels.HIGH,
          severityWeight(riskLevels.HIGH),
          `${level} 专家费 ${item.amount} 元，超过 ${halfDays} 个半天标准 ${limit} 元。`,
          '请按专家职称与时长调整报销金额。'
        )
      );
    }
  }
}

function checkBudgetRules(expense, categoryAmounts, issues) {
  if (!expense.projectId) {
    return 'SAFE';
  }
  const project = getProjectById(expense.projectId);
  if (!project) {
    return 'SAFE';
  }
  let overallWarning = 'SAFE';

  const totalRatio = project.totalBudget > 0 ? (project.usedBudget + expense.totalAmount) / project.totalBudget : 0;
  overallWarning = getBudgetWarningLevel(totalRatio);
  if (overallWarning === 'BLOCK') {
    issues.push(
      createIssue(
        'PROJECT_BUDGET_EXCEEDED',
        riskLevels.CRITICAL,
        severityWeight(riskLevels.CRITICAL),
        `项目总预算将超支，当前总预算 ${project.totalBudget} 元，已用 ${project.usedBudget} 元，本次 ${expense.totalAmount} 元。`,
        '请先走预算调整或拆分费用。'
      )
    );
  }

  for (const [category, amount] of Object.entries(categoryAmounts)) {
    const budget = getProjectBudgetByCategory(expense.projectId, category);
    if (!budget) {
      continue;
    }
    const ratio = budget.budgetAmount > 0 ? (budget.usedAmount + amount) / budget.budgetAmount : 0;
    const warning = getBudgetWarningLevel(ratio);
    if (warning === 'BLOCK') {
      issues.push(
        createIssue(
          'CATEGORY_BUDGET_EXCEEDED',
          riskLevels.CRITICAL,
          severityWeight(riskLevels.CRITICAL),
          `${category} 科目预算不足，预算 ${budget.budgetAmount} 元，已用 ${budget.usedAmount} 元，本次 ${amount} 元。`,
          '请调整项目预算或重新归类费用。'
        )
      );
    } else if (warning !== 'SAFE') {
      issues.push(
        createIssue(
          'CATEGORY_BUDGET_WARNING',
          riskLevels.MEDIUM,
          severityWeight(riskLevels.MEDIUM),
          `${category} 科目预算使用率将达到 ${Math.round(ratio * 100)}%。`,
          '请关注预算执行情况，必要时提前申请调整。'
        )
      );
    }
    if (['RED', 'BLOCK'].includes(warning)) {
      overallWarning = warning;
    } else if (overallWarning === 'SAFE' && warning !== 'SAFE') {
      overallWarning = warning;
    }
  }
  return overallWarning;
}

function buildMlPrediction(expense, issues) {
  const last30DaysCount = one(
    `
      SELECT COUNT(*) AS count
      FROM expense
      WHERE user_id = ? AND expense_date >= date('now', '-30 day')
        AND status IN ('PENDING_APPROVAL', 'APPROVING', 'APPROVED', 'COMPLETED')
    `,
    [expense.userId]
  )?.count ?? 0;

  const avgAmount = one(
    `
      SELECT COALESCE(AVG(total_amount), 0) AS amount
      FROM expense
      WHERE user_id = ? AND status IN ('APPROVED', 'COMPLETED')
    `,
    [expense.userId]
  )?.amount ?? 0;

  const amountOutlier = avgAmount > 0 ? expense.totalAmount > avgAmount * 3 : false;
  if (last30DaysCount > 10) {
    issues.push(
      createIssue(
        'HIGH_FREQUENCY_REIMBURSEMENT',
        riskLevels.MEDIUM,
        severityWeight(riskLevels.MEDIUM),
        `30 天内报销次数达到 ${last30DaysCount} 次。`,
        '请由财务重点复核近期报销频率。'
      )
    );
  }
  if (amountOutlier) {
    issues.push(
      createIssue(
        'AMOUNT_OUTLIER',
        riskLevels.MEDIUM,
        severityWeight(riskLevels.MEDIUM),
        `本次报销金额 ${expense.totalAmount} 元，显著高于个人历史均值 ${roundCurrency(avgAmount)} 元。`,
        '请说明金额异常原因。'
      )
    );
  }

  return {
    frequencyRisk: last30DaysCount > 10 ? 'MEDIUM' : 'LOW',
    amountOutlier,
    baselineAverageAmount: roundCurrency(avgAmount),
    recentExpenseCount: last30DaysCount
  };
}

export async function reviewExpense(expenseId) {
  const startedAt = Date.now();
  const expense = getExpenseAggregate(expenseId);
  if (!expense) {
    throw new HttpError(404, 'EXPENSE_NOT_FOUND', '报销单不存在');
  }
  const actor = getUserById(expense.userId);
  const issues = [];
  const categoryAmounts = {};

  const itemTotal = roundCurrency(expense.items.reduce((sum, item) => sum + item.amount, 0));
  const invoiceTotal = roundCurrency(expense.invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0));

  if (itemTotal !== roundCurrency(expense.totalAmount)) {
    issues.push(
      createIssue(
        'ITEM_TOTAL_MISMATCH',
        riskLevels.HIGH,
        severityWeight(riskLevels.HIGH),
        `报销单总金额 ${expense.totalAmount} 元与明细汇总 ${itemTotal} 元不一致。`,
        '请检查费用明细金额。'
      )
    );
  }

  if (invoiceTotal !== roundCurrency(expense.invoiceAmount)) {
    issues.push(
      createIssue(
        'INVOICE_TOTAL_MISMATCH',
        riskLevels.MEDIUM,
        severityWeight(riskLevels.MEDIUM),
        `发票总金额 ${expense.invoiceAmount} 元与已关联发票汇总 ${invoiceTotal} 元不一致。`,
        '请检查发票关联关系和金额。'
      )
    );
  }

  for (const item of expense.items) {
    categoryAmounts[item.category] = roundCurrency((categoryAmounts[item.category] ?? 0) + item.amount);
    const invoice = expense.invoices.find((candidate) => candidate.id === item.invoiceId) ?? null;
    if (!['伙食补助', '公杂费'].includes(item.category)) {
      checkInvoiceRules(expense, invoice, issues);
    }
    checkItemRules(expense, item, actor, issues);
  }

  const budgetWarningLevel = checkBudgetRules(expense, categoryAmounts, issues);
  const mlPrediction = buildMlPrediction(expense, issues);

  if (expense.totalAmount > 50000) {
    issues.push(
      createIssue(
        'HIGH_AMOUNT',
        riskLevels.HIGH,
        severityWeight(riskLevels.HIGH),
        '单笔报销金额超过 5 万元。',
        '建议启动院领导终审与专项说明。'
      )
    );
  }

  if (isSensitiveExpense(expense.expenseType, expense.items[0]?.category)) {
    issues.push(
      createIssue(
        'SENSITIVE_EXPENSE',
        riskLevels.MEDIUM,
        severityWeight(riskLevels.MEDIUM),
        `${expense.expenseType} 属于敏感费用类型。`,
        '请补充接待名单、专家简历或相关审批附件。'
      )
    );
  }

  const totalDeduction = issues.reduce((sum, item) => sum + item.score, 0);
  const score = Math.max(0, 100 - totalDeduction);
  const severityFromIssues =
    issues.find((item) => item.level === riskLevels.CRITICAL)?.level ??
    issues.find((item) => item.level === riskLevels.HIGH)?.level ??
    issues.find((item) => item.level === riskLevels.MEDIUM)?.level ??
    scoreSeverity(score);

  const decision = decideOutcome(score, issues);
  const suggestions = [...new Set(issues.map((issue) => issue.suggestion))];
  const ruleCheckResult = {
    checked: expense.items.length + expense.invoices.length + 6,
    passed: Math.max(0, expense.items.length + expense.invoices.length + 6 - issues.length),
    warning: issues.filter((item) => item.level === riskLevels.MEDIUM || item.level === riskLevels.LOW).length,
    failed: issues.filter((item) => item.level === riskLevels.HIGH || item.level === riskLevels.CRITICAL).length,
    budgetWarningLevel
  };

  const ruleReview = {
    overallScore: score,
    riskLevel: severityFromIssues,
    decision,
    issues,
    suggestions,
    ruleCheckResult,
    mlPrediction
  };
  const llmAnalysis = await analyzeExpenseWithKimi({ expense, ruleReview });
  const llmIssues = llmAnalysis.status === 'success' ? createLlmIssues(llmAnalysis) : [];
  const combinedIssues = [...issues, ...llmIssues];
  const combinedSuggestions = [...new Set([...suggestions, ...(llmAnalysis.recommendations ?? [])])];
  const finalDecision = mergeReviewDecision(decision, llmAnalysis.suggestedDecision);
  const finalRiskLevel = mergeReviewRisk(severityFromIssues, llmAnalysis.suggestedRiskLevel);
  const reviewType = llmAnalysis.status === 'success' ? 'HYBRID' : 'RULE';

  run(
    `
      INSERT INTO ai_review_result (
        expense_id, review_type, status, overall_score, risk_level,
        rule_check_result, ml_prediction, issues, suggestions, decision,
        processing_time_ms, model_version, updated_at
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(expense_id) DO UPDATE SET
        review_type = excluded.review_type,
        overall_score = excluded.overall_score,
        risk_level = excluded.risk_level,
        rule_check_result = excluded.rule_check_result,
        ml_prediction = excluded.ml_prediction,
        issues = excluded.issues,
        suggestions = excluded.suggestions,
        decision = excluded.decision,
        processing_time_ms = excluded.processing_time_ms,
        updated_at = CURRENT_TIMESTAMP
    `,
    [
      expenseId,
      reviewType,
      score,
      finalRiskLevel,
      stringifyJson(ruleCheckResult),
      stringifyJson({
        ...mlPrediction,
        llmAnalysis
      }),
      stringifyJson(combinedIssues),
      stringifyJson(combinedSuggestions),
      finalDecision,
      Date.now() - startedAt,
      llmAnalysis.status === 'success' ? `rule-engine-1.0+${llmAnalysis.model ?? 'kimi'}` : 'rule-engine-1.0'
    ]
  );

  run(
    `
      UPDATE expense
      SET
        ai_review_status = ?,
        ai_review_score = ?,
        ai_risk_level = ?,
        ai_decision = ?,
        budget_warning_level = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [finalDecision === decisionTypes.REJECT ? 3 : 2, score, finalRiskLevel, finalDecision, budgetWarningLevel, expenseId]
  );

  return {
    expenseId,
    overallScore: score,
    riskLevel: finalRiskLevel,
    issues: combinedIssues,
    suggestions: combinedSuggestions,
    decision: finalDecision,
    ruleCheckResult,
    mlPrediction: {
      ...mlPrediction,
      llmAnalysis
    },
    llmAnalysis,
    processingTimeMs: Date.now() - startedAt
  };
}
