import { one, query } from '../db/database.js';
import { canAccessExpense } from './reference-service.js';
import { parseJson, roundCurrency } from '../lib/utils.js';

function mapInvoiceRow(row) {
  return {
    id: row.id,
    invoiceCode: row.invoice_code,
    invoiceNumber: row.invoice_number,
    invoiceType: row.invoice_type,
    invoiceDate: row.invoice_date,
    totalAmount: roundCurrency(row.total_amount),
    amountWithoutTax: roundCurrency(row.amount_without_tax),
    taxAmount: roundCurrency(row.tax_amount),
    purchaserName: row.purchaser_name,
    purchaserTaxNo: row.purchaser_tax_no,
    sellerName: row.seller_name,
    sellerTaxNo: row.seller_tax_no,
    verifyStatus: row.verify_status,
    verifyTime: row.verify_time,
    verifyResult: parseJson(row.verify_result, {}),
    duplicateCheckStatus: row.duplicate_check_status,
    duplicateExpenseId: row.duplicate_expense_id,
    imageUrl: row.image_url,
    ocrResult: parseJson(row.ocr_result, {})
  };
}

function mapExpenseSummaryRow(row) {
  return {
    id: row.id,
    expenseNo: row.expense_no,
    userId: row.user_id,
    userName: row.user_name,
    deptId: row.dept_id,
    deptName: row.dept_name,
    projectId: row.project_id,
    projectName: row.project_name,
    projectManagerId: row.project_manager_id,
    projectManagerName: row.project_manager_name,
    expenseDate: row.expense_date,
    totalAmount: roundCurrency(row.total_amount),
    invoiceAmount: roundCurrency(row.invoice_amount),
    currency: row.currency,
    status: row.status,
    expenseType: row.expense_type,
    remark: row.remark,
    submitTime: row.submit_time,
    completeTime: row.complete_time,
    workflowInstanceId: row.workflow_instance_id,
    aiReviewStatus: row.ai_review_status,
    aiReviewScore: row.ai_review_score,
    aiRiskLevel: row.ai_risk_level,
    aiDecision: row.ai_decision,
    budgetWarningLevel: row.budget_warning_level,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function getExpenseAggregate(expenseId) {
  const base = one(
    `
      SELECT
        e.*,
        u.real_name AS user_name,
        d.name AS dept_name,
        p.name AS project_name,
        p.project_no AS project_no,
        p.manager_id AS project_manager_id,
        pm.real_name AS project_manager_name
      FROM expense e
      LEFT JOIN sys_user u ON u.id = e.user_id
      LEFT JOIN sys_dept d ON d.id = e.dept_id
      LEFT JOIN project_info p ON p.id = e.project_id
      LEFT JOIN sys_user pm ON pm.id = p.manager_id
      WHERE e.id = ?
    `,
    [expenseId]
  );
  if (!base) {
    return null;
  }

  const expense = mapExpenseSummaryRow(base);
  const items = query(
    `
      SELECT *
      FROM expense_item
      WHERE expense_id = ?
      ORDER BY seq_no
    `,
    [expenseId]
  ).map((row) => ({
    id: row.id,
    expenseId: row.expense_id,
    seqNo: row.seq_no,
    category: row.category,
    subCategory: row.sub_category,
    amount: roundCurrency(row.amount),
    invoiceId: row.invoice_id,
    expenseDate: row.expense_date,
    description: row.description,
    startPlace: row.start_place,
    endPlace: row.end_place,
    metadata: parseJson(row.metadata_json, {})
  }));

  const invoiceIds = items.map((item) => item.invoiceId).filter(Boolean);
  const invoices = invoiceIds.length
    ? query(
        `
          SELECT *
          FROM invoice
          WHERE id IN (${invoiceIds.map(() => '?').join(',')})
        `,
        invoiceIds
      ).map(mapInvoiceRow)
    : [];

  const aiReview = one(
    `
      SELECT *
      FROM ai_review_result
      WHERE expense_id = ?
    `,
    [expenseId]
  );

  const currentTask = one(
    `
      SELECT
        wt.*,
        u.real_name AS assignee_name
      FROM workflow_task wt
      LEFT JOIN sys_user u ON u.id = wt.assignee_id
      WHERE wt.expense_id = ? AND wt.status = 'PENDING'
      ORDER BY wt.id
      LIMIT 1
    `,
    [expenseId]
  );

  const history = query(
    `
      SELECT
        wh.*,
        u.real_name AS assignee_name
      FROM workflow_history wh
      LEFT JOIN sys_user u ON u.id = wh.assignee_id
      WHERE wh.expense_id = ?
      ORDER BY wh.id
    `,
    [expenseId]
  ).map((row) => ({
    id: row.id,
    taskId: row.task_id,
    nodeId: row.node_id,
    nodeName: row.node_name,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name,
    action: row.action,
    comment: row.comment,
    variables: parseJson(row.variables, {}),
    actionTime: row.action_time
  }));

  return {
    ...expense,
    projectNo: base.project_no,
    items,
    invoices,
    aiReview: (() => {
      if (!aiReview) {
        return null;
      }
      const mlPrediction = parseJson(aiReview.ml_prediction, {});
      return {
        id: aiReview.id,
        reviewType: aiReview.review_type,
        status: aiReview.status,
        overallScore: aiReview.overall_score,
        riskLevel: aiReview.risk_level,
        ruleCheckResult: parseJson(aiReview.rule_check_result, {}),
        mlPrediction,
        llmAnalysis: mlPrediction.llmAnalysis ?? null,
        issues: parseJson(aiReview.issues, []),
        suggestions: parseJson(aiReview.suggestions, []),
        decision: aiReview.decision,
        processingTimeMs: aiReview.processing_time_ms,
        modelVersion: aiReview.model_version
      };
    })(),
    currentTask: currentTask
      ? {
          id: currentTask.id,
          nodeId: currentTask.node_id,
          nodeName: currentTask.node_name,
          approvalLevel: currentTask.approval_level,
          assigneeId: currentTask.assignee_id,
          assigneeName: currentTask.assignee_name,
          dueTime: currentTask.due_time,
          status: currentTask.status
        }
      : null,
    workflowHistory: history
  };
}

export function listExpenseAggregates(actor, filters = {}) {
  const conditions = [];
  const params = [];
  if (filters.status) {
    conditions.push('e.status = ?');
    params.push(filters.status);
  }
  if (filters.expenseType) {
    conditions.push('e.expense_type = ?');
    params.push(filters.expenseType);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = query(
    `
      SELECT
        e.*,
        u.real_name AS user_name,
        d.name AS dept_name,
        p.name AS project_name,
        p.manager_id AS project_manager_id,
        pm.real_name AS project_manager_name
      FROM expense e
      LEFT JOIN sys_user u ON u.id = e.user_id
      LEFT JOIN sys_dept d ON d.id = e.dept_id
      LEFT JOIN project_info p ON p.id = e.project_id
      LEFT JOIN sys_user pm ON pm.id = p.manager_id
      ${where}
      ORDER BY e.id DESC
    `,
    params
  );

  return rows
    .map(mapExpenseSummaryRow)
    .filter((expense) => (actor ? canAccessExpense(actor, expense) : true))
    .map((expense) => {
      const review = one(
        `
          SELECT overall_score, risk_level, decision
          FROM ai_review_result
          WHERE expense_id = ?
        `,
        [expense.id]
      );
      const task = one(
        `
          SELECT wt.node_name, wt.assignee_id, u.real_name AS assignee_name
          FROM workflow_task wt
          LEFT JOIN sys_user u ON u.id = wt.assignee_id
          WHERE wt.expense_id = ? AND wt.status = 'PENDING'
          ORDER BY wt.id
          LIMIT 1
        `,
        [expense.id]
      );
      return {
        ...expense,
        aiReviewScore: review?.overall_score ?? expense.aiReviewScore,
        aiRiskLevel: review?.risk_level ?? expense.aiRiskLevel,
        aiDecision: review?.decision ?? expense.aiDecision,
        currentNodeName: task?.node_name ?? null,
        currentAssigneeId: task?.assignee_id ?? null,
        currentAssigneeName: task?.assignee_name ?? null
      };
    });
}
