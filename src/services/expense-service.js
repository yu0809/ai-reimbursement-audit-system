import { HttpError, ensure } from '../lib/http.js';
import { makeExpenseNo, roundCurrency, stringifyJson } from '../lib/utils.js';
import { transaction, run } from '../db/database.js';
import { expenseStatuses, roles } from '../constants.js';
import { getExpenseAggregate, listExpenseAggregates } from './expense-query-service.js';
import { canAccessExpense, hasRole } from './reference-service.js';
import { writeAuditLog, writeChangeHistory } from './audit-service.js';
import { reviewExpense } from './review-service.js';
import { startWorkflow, terminateWorkflowForWithdraw } from './workflow-service.js';

function normalizeItem(item, index) {
  ensure(item.category, 400, 'ITEM_CATEGORY_REQUIRED', `第 ${index + 1} 条费用明细缺少费用类别`);
  ensure(item.amount != null, 400, 'ITEM_AMOUNT_REQUIRED', `第 ${index + 1} 条费用明细缺少金额`);
  return {
    seqNo: index + 1,
    category: item.category,
    subCategory: item.subCategory ?? null,
    amount: roundCurrency(item.amount),
    invoiceId: item.invoiceId ? Number(item.invoiceId) : null,
    expenseDate: item.expenseDate ?? null,
    description: item.description ?? null,
    startPlace: item.startPlace ?? null,
    endPlace: item.endPlace ?? null,
    metadata: item.metadata ?? {}
  };
}

function normalizeExpensePayload(payload) {
  const items = (payload.items ?? []).map(normalizeItem);
  const totalAmount = roundCurrency(items.reduce((sum, item) => sum + item.amount, 0));
  const invoiceIds = [...new Set(items.map((item) => item.invoiceId).filter(Boolean))];
  return {
    projectId: payload.projectId ? Number(payload.projectId) : null,
    expenseDate: payload.expenseDate,
    expenseType: payload.expenseType ?? items[0]?.category ?? '其他费用',
    remark: payload.remark ?? '',
    items,
    totalAmount,
    invoiceAmount: payload.invoiceAmount != null ? roundCurrency(payload.invoiceAmount) : totalAmount,
    currency: payload.currency ?? 'CNY',
    invoiceIds
  };
}

function persistItems(expenseId, items) {
  run('DELETE FROM expense_item WHERE expense_id = ?', [expenseId]);
  for (const item of items) {
    run(
      `
        INSERT INTO expense_item (
          expense_id, seq_no, category, sub_category, amount, invoice_id, expense_date,
          description, start_place, end_place, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        expenseId,
        item.seqNo,
        item.category,
        item.subCategory,
        item.amount,
        item.invoiceId,
        item.expenseDate,
        item.description,
        item.startPlace,
        item.endPlace,
        stringifyJson(item.metadata)
      ]
    );
  }
}

function ensureEditable(expense) {
  ensure(expense, 404, 'EXPENSE_NOT_FOUND', '报销单不存在');
  ensure(
    [expenseStatuses.DRAFT, expenseStatuses.REJECTED, expenseStatuses.WITHDRAWN].includes(expense.status),
    409,
    'EXPENSE_NOT_EDITABLE',
    '当前状态下不可编辑报销单'
  );
}

export function listExpenses(actor, filters = {}) {
  return listExpenseAggregates(actor, filters);
}

export function getExpenseById(expenseId, actor) {
  const expense = getExpenseAggregate(expenseId);
  ensure(expense, 404, 'EXPENSE_NOT_FOUND', '报销单不存在');
  ensure(canAccessExpense(actor, expense), 403, 'EXPENSE_FORBIDDEN', '无权查看该报销单');
  return expense;
}

export function createExpense(payload, actor, context) {
  const normalized = normalizeExpensePayload(payload);
  ensure(normalized.items.length > 0, 400, 'EXPENSE_ITEMS_REQUIRED', '至少需要一条费用明细');
  ensure(normalized.expenseDate, 400, 'EXPENSE_DATE_REQUIRED', '报销日期不能为空');

  return transaction(() => {
    const result = run(
      `
        INSERT INTO expense (
          expense_no, user_id, dept_id, project_id, expense_date, total_amount, invoice_amount,
          currency, status, expense_type, remark
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        makeExpenseNo(),
        actor.id,
        actor.deptId,
        normalized.projectId,
        normalized.expenseDate,
        normalized.totalAmount,
        normalized.invoiceAmount,
        normalized.currency,
        expenseStatuses.DRAFT,
        normalized.expenseType,
        normalized.remark
      ]
    );
    const expenseId = Number(result.lastInsertRowid);
    persistItems(expenseId, normalized.items);
    const expense = getExpenseAggregate(expenseId);

    writeChangeHistory({
      tableName: 'expense',
      recordId: expenseId,
      changeType: 'INSERT',
      actor,
      before: {},
      after: expense,
      reason: '创建报销单'
    });
    writeAuditLog({
      actor,
      context,
      operationType: 'EXPENSE_CREATE',
      operationDesc: '创建报销单',
      businessType: 'EXPENSE',
      businessId: expenseId,
      operationData: expense
    });
    return expense;
  });
}

export function updateExpense(expenseId, payload, actor, context) {
  const before = getExpenseAggregate(expenseId);
  ensureEditable(before);
  ensure(before.userId === actor.id || hasRole(actor, roles.ADMIN), 403, 'EXPENSE_FORBIDDEN', '无权编辑该报销单');

  const normalized = normalizeExpensePayload(payload);
  ensure(normalized.items.length > 0, 400, 'EXPENSE_ITEMS_REQUIRED', '至少需要一条费用明细');

  return transaction(() => {
    run(
      `
        UPDATE expense
        SET project_id = ?, expense_date = ?, total_amount = ?, invoice_amount = ?, currency = ?,
            expense_type = ?, remark = ?, status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      [
        normalized.projectId,
        normalized.expenseDate,
        normalized.totalAmount,
        normalized.invoiceAmount,
        normalized.currency,
        normalized.expenseType,
        normalized.remark,
        expenseStatuses.DRAFT,
        expenseId
      ]
    );
    persistItems(expenseId, normalized.items);
    const after = getExpenseAggregate(expenseId);
    writeChangeHistory({
      tableName: 'expense',
      recordId: expenseId,
      changeType: 'UPDATE',
      actor,
      before,
      after,
      reason: '更新报销单'
    });
    writeAuditLog({
      actor,
      context,
      operationType: 'EXPENSE_UPDATE',
      operationDesc: '更新报销单',
      businessType: 'EXPENSE',
      businessId: expenseId,
      operationData: after
    });
    return after;
  });
}

export function deleteExpense(expenseId, actor, context) {
  const before = getExpenseAggregate(expenseId);
  ensureEditable(before);
  ensure(before.userId === actor.id || hasRole(actor, roles.ADMIN), 403, 'EXPENSE_FORBIDDEN', '无权删除该报销单');

  transaction(() => {
    run('DELETE FROM expense_item WHERE expense_id = ?', [expenseId]);
    run('DELETE FROM expense WHERE id = ?', [expenseId]);
  });

  writeAuditLog({
    actor,
    context,
    operationType: 'EXPENSE_DELETE',
    operationDesc: '删除草稿报销单',
    businessType: 'EXPENSE',
    businessId: expenseId,
    operationData: before
  });
}

export async function runExpenseAiReview(expenseId, actor, context) {
  const expense = getExpenseAggregate(expenseId);
  ensure(expense, 404, 'EXPENSE_NOT_FOUND', '报销单不存在');
  ensure(canAccessExpense(actor, expense), 403, 'EXPENSE_FORBIDDEN', '无权查看该报销单');

  const reviewResult = await reviewExpense(expenseId);
  writeAuditLog({
    actor,
    context,
    operationType: 'EXPENSE_AI_REVIEW',
    operationDesc: '执行报销单 AI 预审',
    businessType: 'EXPENSE',
    businessId: expenseId,
    operationData: {
      expenseNo: expense.expenseNo,
      decision: reviewResult.decision,
      riskLevel: reviewResult.riskLevel,
      llmStatus: reviewResult.llmAnalysis?.status ?? null
    }
  });
  return getExpenseAggregate(expenseId);
}

export async function submitExpense(expenseId, actor, context) {
  const expense = getExpenseAggregate(expenseId);
  ensureEditable(expense);
  ensure(expense.userId === actor.id || hasRole(actor, roles.ADMIN), 403, 'EXPENSE_FORBIDDEN', '无权提交该报销单');

  const reviewResult = await reviewExpense(expenseId);
  if (reviewResult.decision === 'reject') {
    throw new HttpError(422, 'AI_REVIEW_REJECTED', 'AI 审核未通过，禁止直接提交', reviewResult);
  }
  return startWorkflow(expenseId, actor, reviewResult, context);
}

export function withdrawExpense(expenseId, actor, context) {
  const before = getExpenseAggregate(expenseId);
  ensure(before, 404, 'EXPENSE_NOT_FOUND', '报销单不存在');
  ensure(before.userId === actor.id || hasRole(actor, roles.ADMIN), 403, 'EXPENSE_FORBIDDEN', '无权撤回该报销单');
  ensure(
    [expenseStatuses.PENDING_APPROVAL, expenseStatuses.APPROVING].includes(before.status),
    409,
    'EXPENSE_NOT_WITHDRAWABLE',
    '当前状态下不可撤回'
  );

  transaction(() => {
    terminateWorkflowForWithdraw(expenseId, actor, context);
    run(
      `
        UPDATE expense
        SET status = ?, workflow_instance_id = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      [expenseStatuses.DRAFT, expenseId]
    );
  });

  const after = getExpenseAggregate(expenseId);
  writeChangeHistory({
    tableName: 'expense',
    recordId: expenseId,
    changeType: 'UPDATE',
    actor,
    before,
    after,
    reason: '撤回报销单'
  });
  return after;
}
