import { HttpError, ensure } from '../lib/http.js';
import { nowIso, stringifyJson } from '../lib/utils.js';
import { one, query, run } from '../db/database.js';
import { expenseStatuses, roles, taskStatuses, workflowStatuses } from '../constants.js';
import { getExpenseAggregate } from './expense-query-service.js';
import {
  getDepartmentLeader,
  getPrimaryApproverByRole,
  getUserById,
  hasRole,
  updateProjectBudgetUsage
} from './reference-service.js';
import { writeAuditLog, writeChangeHistory } from './audit-service.js';
import { isSensitiveExpense, workflowRules } from '../rules/standards.js';

function dedupeSteps(steps, applicantId) {
  const seen = new Set();
  return steps.filter((step) => {
    if (!step.assigneeId || step.assigneeId === applicantId) {
      return false;
    }
    if (seen.has(step.assigneeId)) {
      return false;
    }
    seen.add(step.assigneeId);
    return true;
  });
}

function dueTimeByNode(nodeId) {
  const days = workflowRules.dueDays[nodeId] ?? 3;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

export function buildApprovalPlan(expense) {
  const projectManager = expense.projectManagerId ? getUserById(expense.projectManagerId) : null;
  const deptLeader = getDepartmentLeader(expense.deptId);
  const financeApprover = getPrimaryApproverByRole(roles.FINANCE);
  const divisionLeader = getPrimaryApproverByRole(roles.DIVISION_LEADER);
  const president = getPrimaryApproverByRole(roles.PRESIDENT);

  const needsDivisionLeader =
    expense.totalAmount > 5000 ||
    ['HIGH', 'CRITICAL'].includes(expense.aiRiskLevel ?? '') ||
    expense.budgetWarningLevel === 'BLOCK' ||
    isSensitiveExpense(expense.expenseType, expense.items[0]?.category);
  const needsPresident =
    expense.totalAmount > 20000 ||
    expense.totalAmount > 50000 ||
    expense.budgetWarningLevel === 'BLOCK' ||
    expense.aiRiskLevel === 'CRITICAL';

  return dedupeSteps(
    [
      projectManager
        ? {
            nodeId: 'project_review',
            nodeName: '项目负责人审核',
            approvalLevel: 'PROJECT',
            assigneeId: projectManager.id
          }
        : null,
      deptLeader
        ? {
            nodeId: 'dept_review',
            nodeName: '部门负责人审批',
            approvalLevel: 'DEPT',
            assigneeId: deptLeader.id
          }
        : null,
      {
        nodeId: 'finance_review',
        nodeName: '财务复核',
        approvalLevel: 'FINANCE',
        assigneeId: financeApprover.id
      },
      needsDivisionLeader
        ? {
            nodeId: 'division_review',
            nodeName: '分管领导审批',
            approvalLevel: 'DIVISION',
            assigneeId: divisionLeader.id
          }
        : null,
      needsPresident
        ? {
            nodeId: 'president_review',
            nodeName: '院领导终审',
            approvalLevel: 'PRESIDENT',
            assigneeId: president.id
          }
        : null
    ].filter(Boolean),
    expense.userId
  );
}

function insertTask(instanceId, expenseId, step) {
  const result = run(
    `
      INSERT INTO workflow_task (
        instance_id, expense_id, node_id, node_name, approval_level, assignee_id, status, due_time
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [instanceId, expenseId, step.nodeId, step.nodeName, step.approvalLevel, step.assigneeId, taskStatuses.PENDING, dueTimeByNode(step.nodeId)]
  );
  return Number(result.lastInsertRowid);
}

function addNotification(userId, title, content, businessId) {
  run(
    `
      INSERT INTO notification (
        user_id, type, title, content, business_type, business_id, read_status
      ) VALUES (?, 'TODO', ?, ?, 'EXPENSE', ?, 0)
    `,
    [userId, title, content, businessId]
  );
}

export function startWorkflow(expenseId, actor, reviewResult, context) {
  const expense = getExpenseAggregate(expenseId);
  ensure(expense, 404, 'EXPENSE_NOT_FOUND', '报销单不存在');
  const plan = buildApprovalPlan({ ...expense, aiRiskLevel: reviewResult.riskLevel, budgetWarningLevel: reviewResult.ruleCheckResult.budgetWarningLevel });
  ensure(plan.length > 0, 500, 'WORKFLOW_EMPTY', '审批流程未生成');

  const insert = run(
    `
      INSERT INTO workflow_instance (
        workflow_key, business_key, business_type, status, start_time,
        start_user_id, current_node_id, variables
      ) VALUES (?, ?, 'EXPENSE', ?, ?, ?, ?, ?)
    `,
    [
      workflowRules.routeKey,
      expense.expenseNo,
      workflowStatuses.RUNNING,
      nowIso(),
      actor.id,
      plan[0].nodeId,
      stringifyJson({
        currentIndex: 0,
        plan,
        reviewResult
      })
    ]
  );

  const instanceId = Number(insert.lastInsertRowid);
  const taskId = insertTask(instanceId, expenseId, plan[0]);

  run(
    `
      INSERT INTO workflow_history (
        instance_id, task_id, expense_id, node_id, node_name, assignee_id, action, comment, variables, action_time
      ) VALUES (?, ?, ?, ?, ?, ?, 'SUBMIT', ?, ?, ?)
    `,
    [instanceId, taskId, expenseId, 'submit', '提交报销', actor.id, '提交审批流程', stringifyJson({ plan }), nowIso()]
  );

  const before = expense;
  run(
    `
      UPDATE expense
      SET status = ?, submit_time = ?, workflow_instance_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [expenseStatuses.APPROVING, nowIso(), instanceId, expenseId]
  );
  const after = getExpenseAggregate(expenseId);

  addNotification(plan[0].assigneeId, `待办审批：${expense.expenseNo}`, `${actor.realName} 提交了一笔 ${expense.expenseType} 报销。`, expenseId);
  writeChangeHistory({
    tableName: 'expense',
    recordId: expenseId,
    changeType: 'UPDATE',
    actor,
    before,
    after,
    reason: '提交审批'
  });
  writeAuditLog({
    actor,
    context,
    operationType: 'EXPENSE_SUBMIT',
    operationDesc: '提交报销单进入审批流程',
    businessType: 'EXPENSE',
    businessId: expenseId,
    operationData: { instanceId, taskId, firstNode: plan[0] }
  });
  return after;
}

function loadTask(taskId) {
  return one(
    `
      SELECT wt.*, wi.variables, wi.status AS instance_status, wi.current_node_id, wi.business_key
      FROM workflow_task wt
      JOIN workflow_instance wi ON wi.id = wt.instance_id
      WHERE wt.id = ?
    `,
    [taskId]
  );
}

function appendHistory(task, actor, action, comment, variables = {}) {
  run(
    `
      INSERT INTO workflow_history (
        instance_id, task_id, expense_id, node_id, node_name, assignee_id, action, comment, variables, action_time
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [task.instance_id, task.id, task.expense_id, task.node_id, task.node_name, actor.id, action, comment, stringifyJson(variables), nowIso()]
  );
}

function markTaskComplete(taskId, action, comment) {
  run(
    `
      UPDATE workflow_task
      SET status = ?, action = ?, comment = ?, claim_time = COALESCE(claim_time, CURRENT_TIMESTAMP),
          complete_time = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [taskStatuses.COMPLETED, action, comment, taskId]
  );
}

function createNextStep(task, plan, nextIndex, contextMessage) {
  const step = plan[nextIndex];
  const nextTaskId = insertTask(task.instance_id, task.expense_id, step);
  run(
    `
      UPDATE workflow_instance
      SET current_node_id = ?, variables = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [step.nodeId, stringifyJson({ currentIndex: nextIndex, plan }), task.instance_id]
  );
  addNotification(step.assigneeId, `待办审批：${task.business_key}`, contextMessage, task.expense_id);
  return nextTaskId;
}

function summarizeCategoryAmounts(expense) {
  return expense.items.reduce((accumulator, item) => {
    accumulator[item.category] = (accumulator[item.category] ?? 0) + item.amount;
    return accumulator;
  }, {});
}

export function approveTask(taskId, actor, comment, context) {
  const task = loadTask(taskId);
  ensure(task, 404, 'TASK_NOT_FOUND', '审批任务不存在');
  ensure(task.status === taskStatuses.PENDING, 409, 'TASK_FINISHED', '审批任务已处理');
  ensure(task.assignee_id === actor.id || hasRole(actor, roles.ADMIN), 403, 'TASK_FORBIDDEN', '当前用户无权处理该任务');

  markTaskComplete(taskId, 'APPROVE', comment);
  const state = JSON.parse(task.variables);
  appendHistory(task, actor, 'APPROVE', comment, { currentIndex: state.currentIndex });

  const nextIndex = state.currentIndex + 1;
  if (nextIndex < state.plan.length) {
    createNextStep(task, state.plan, nextIndex, `${actor.realName} 已完成上一环节审批，请继续处理。`);
    writeAuditLog({
      actor,
      context,
      operationType: 'APPROVAL_PASS',
      operationDesc: `审批通过：${task.node_name}`,
      businessType: 'EXPENSE',
      businessId: task.expense_id,
      operationData: { taskId, nextIndex }
    });
    return getExpenseAggregate(task.expense_id);
  }

  const before = getExpenseAggregate(task.expense_id);
  const expense = getExpenseAggregate(task.expense_id);
  updateProjectBudgetUsage(expense.projectId, summarizeCategoryAmounts(expense));

  run(
    `
      UPDATE workflow_instance
      SET status = ?, end_time = ?, current_node_id = 'completed', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [workflowStatuses.COMPLETED, nowIso(), task.instance_id]
  );
  run(
    `
      UPDATE expense
      SET status = ?, complete_time = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [expenseStatuses.APPROVED, nowIso(), task.expense_id]
  );
  run(
    `
      INSERT INTO notification (
        user_id, type, title, content, business_type, business_id, read_status
      ) VALUES (?, 'SYSTEM', ?, ?, 'EXPENSE', ?, 0)
    `,
    [expense.userId, `报销单 ${expense.expenseNo} 已通过`, `${actor.realName} 已完成最终审批。`, task.expense_id]
  );
  const after = getExpenseAggregate(task.expense_id);
  writeChangeHistory({
    tableName: 'expense',
    recordId: task.expense_id,
    changeType: 'UPDATE',
    actor,
    before,
    after,
    reason: '最终审批通过'
  });
  writeAuditLog({
    actor,
    context,
    operationType: 'APPROVAL_PASS',
    operationDesc: `审批通过并完成：${task.node_name}`,
    businessType: 'EXPENSE',
    businessId: task.expense_id,
    operationData: { taskId, final: true }
  });
  return after;
}

export function rejectTask(taskId, actor, comment, context) {
  const task = loadTask(taskId);
  ensure(task, 404, 'TASK_NOT_FOUND', '审批任务不存在');
  ensure(task.status === taskStatuses.PENDING, 409, 'TASK_FINISHED', '审批任务已处理');
  ensure(task.assignee_id === actor.id || hasRole(actor, roles.ADMIN), 403, 'TASK_FORBIDDEN', '当前用户无权处理该任务');

  const before = getExpenseAggregate(task.expense_id);
  markTaskComplete(taskId, 'REJECT', comment);
  appendHistory(task, actor, 'REJECT', comment, {});
  run(
    `
      UPDATE workflow_instance
      SET status = ?, end_time = ?, current_node_id = 'rejected', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [workflowStatuses.TERMINATED, nowIso(), task.instance_id]
  );
  run(
    `
      UPDATE expense
      SET status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [expenseStatuses.REJECTED, task.expense_id]
  );
  const expense = getExpenseAggregate(task.expense_id);
  run(
    `
      INSERT INTO notification (
        user_id, type, title, content, business_type, business_id, read_status
      ) VALUES (?, 'SYSTEM', ?, ?, 'EXPENSE', ?, 0)
    `,
    [expense.userId, `报销单 ${expense.expenseNo} 被驳回`, `${actor.realName} 驳回了报销单，请根据意见修改后重提。`, task.expense_id]
  );
  const after = getExpenseAggregate(task.expense_id);
  writeChangeHistory({
    tableName: 'expense',
    recordId: task.expense_id,
    changeType: 'UPDATE',
    actor,
    before,
    after,
    reason: '审批驳回'
  });
  writeAuditLog({
    actor,
    context,
    operationType: 'APPROVAL_REJECT',
    operationDesc: `审批驳回：${task.node_name}`,
    businessType: 'EXPENSE',
    businessId: task.expense_id,
    operationData: { taskId, comment }
  });
  return after;
}

export function transferTask(taskId, targetUserId, actor, comment, context) {
  const task = loadTask(taskId);
  ensure(task, 404, 'TASK_NOT_FOUND', '审批任务不存在');
  ensure(task.status === taskStatuses.PENDING, 409, 'TASK_FINISHED', '审批任务已处理');
  ensure(task.assignee_id === actor.id || hasRole(actor, roles.ADMIN), 403, 'TASK_FORBIDDEN', '当前用户无权转交该任务');

  const targetUser = getUserById(targetUserId);
  ensure(targetUser, 404, 'TARGET_USER_NOT_FOUND', '目标审批人不存在');

  run(
    `
      UPDATE workflow_task
      SET assignee_id = ?, action = 'TRANSFER', comment = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [targetUserId, comment, taskId]
  );
  appendHistory(task, actor, 'TRANSFER', comment, { targetUserId });
  addNotification(targetUserId, `转交审批：${task.business_key}`, `${actor.realName} 将审批任务转交给您。`, task.expense_id);
  writeAuditLog({
    actor,
    context,
    operationType: 'APPROVAL_TRANSFER',
    operationDesc: `审批转交：${task.node_name}`,
    businessType: 'EXPENSE',
    businessId: task.expense_id,
    operationData: { taskId, targetUserId }
  });
  return getExpenseAggregate(task.expense_id);
}

export function listTodoTasks(actor) {
  return query(
    `
      SELECT
        wt.id,
        wt.expense_id,
        wt.node_name,
        wt.approval_level,
        wt.due_time,
        e.expense_no,
        e.expense_type,
        e.total_amount,
        e.status AS expense_status,
        e.ai_risk_level,
        e.ai_review_score,
        u.real_name AS applicant_name,
        p.name AS project_name
      FROM workflow_task wt
      JOIN expense e ON e.id = wt.expense_id
      LEFT JOIN sys_user u ON u.id = e.user_id
      LEFT JOIN project_info p ON p.id = e.project_id
      WHERE wt.assignee_id = ? AND wt.status = 'PENDING'
      ORDER BY wt.id DESC
    `,
    [actor.id]
  ).map((row) => ({
    id: row.id,
    expenseId: row.expense_id,
    nodeName: row.node_name,
    approvalLevel: row.approval_level,
    dueTime: row.due_time,
    expenseNo: row.expense_no,
    expenseType: row.expense_type,
    totalAmount: row.total_amount,
    expenseStatus: row.expense_status,
    aiRiskLevel: row.ai_risk_level,
    aiReviewScore: row.ai_review_score,
    applicantName: row.applicant_name,
    projectName: row.project_name
  }));
}

export function getApprovalHistory(expenseId) {
  return getExpenseAggregate(expenseId)?.workflowHistory ?? [];
}

export function terminateWorkflowForWithdraw(expenseId, actor, context) {
  const expense = getExpenseAggregate(expenseId);
  ensure(expense, 404, 'EXPENSE_NOT_FOUND', '报销单不存在');
  ensure(expense.workflowInstanceId, 409, 'WORKFLOW_NOT_FOUND', '当前报销单没有活动流程');
  run(
    `
      UPDATE workflow_instance
      SET status = ?, end_time = ?, current_node_id = 'withdrawn', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [workflowStatuses.TERMINATED, nowIso(), expense.workflowInstanceId]
  );
  run(
    `
      UPDATE workflow_task
      SET status = 'TRANSFERRED', action = 'WITHDRAW', comment = '申请人撤回', updated_at = CURRENT_TIMESTAMP
      WHERE expense_id = ? AND status = 'PENDING'
    `,
    [expenseId]
  );
  writeAuditLog({
    actor,
    context,
    operationType: 'EXPENSE_WITHDRAW',
    operationDesc: '撤回报销审批流程',
    businessType: 'EXPENSE',
    businessId: expenseId,
    operationData: { expenseNo: expense.expenseNo }
  });
}
