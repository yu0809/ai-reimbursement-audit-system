import { one, query, run } from '../db/database.js';
import { roles } from '../constants.js';
import { HttpError } from '../lib/http.js';
import { parseJson, roundCurrency } from '../lib/utils.js';
import { getBudgetWarningLevel } from '../rules/standards.js';
import { decryptField } from '../lib/field-crypto.js';
import { maskEmail, maskPhone, maskTaxNo } from '../lib/masking.js';
import { hasAnyRole, roleGroups } from '../lib/access.js';

function loadRolesForUser(userId) {
  return query(
    `
      SELECT r.code
      FROM sys_user_role ur
      JOIN sys_role r ON r.id = ur.role_id
      WHERE ur.user_id = ?
      ORDER BY r.id
    `,
    [userId]
  ).map((item) => item.code);
}

function hydrateUser(row) {
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    username: row.username,
    realName: row.real_name,
    email: decryptField(row.email),
    phone: decryptField(row.phone),
    deptId: row.dept_id,
    deptName: row.dept_name,
    position: row.position,
    employeeNo: row.employee_no,
    rankLevel: row.rank_level,
    managedDeptId: row.managed_dept_id,
    status: row.status,
    roles: loadRolesForUser(row.id)
  };
}

export function getUserById(userId) {
  const row = one(
    `
      SELECT u.*, d.name AS dept_name
      FROM sys_user u
      LEFT JOIN sys_dept d ON d.id = u.dept_id
      WHERE u.id = ?
    `,
    [userId]
  );
  return hydrateUser(row);
}

export function getUserByUsername(username) {
  const row = one(
    `
      SELECT u.*, d.name AS dept_name
      FROM sys_user u
      LEFT JOIN sys_dept d ON d.id = u.dept_id
      WHERE u.username = ?
    `,
    [username]
  );
  if (!row) {
    return null;
  }
  const hydrated = hydrateUser(row);
  hydrated.passwordHash = row.password_hash;
  return hydrated;
}

function presentUserForActor(user, actor) {
  if (!user) {
    return null;
  }
  const canViewSensitive = actor && (actor.id === user.id || hasAnyRole(actor, roleGroups.audit) || actor.roles.includes(roles.ADMIN));
  return {
    ...user,
    email: canViewSensitive ? user.email : maskEmail(user.email),
    phone: canViewSensitive ? user.phone : maskPhone(user.phone)
  };
}

export function listUsers(actor = null) {
  return query(
    `
      SELECT u.id, u.username, u.real_name, u.position, u.rank_level, u.email, u.phone, d.name AS dept_name
      FROM sys_user u
      LEFT JOIN sys_dept d ON d.id = u.dept_id
      WHERE u.status = 1
      ORDER BY u.id
    `
  ).map((row) => ({
    id: row.id,
    username: row.username,
    realName: row.real_name,
    position: row.position,
    rankLevel: row.rank_level,
    deptName: row.dept_name,
    email: decryptField(row.email),
    phone: decryptField(row.phone),
    roles: loadRolesForUser(row.id)
  })).map((user) => presentUserForActor(user, actor));
}

export function getRoleUsers(roleCode) {
  return query(
    `
      SELECT u.id, u.username, u.real_name, u.rank_level, d.name AS dept_name
      FROM sys_user u
      JOIN sys_user_role ur ON ur.user_id = u.id
      JOIN sys_role r ON r.id = ur.role_id
      LEFT JOIN sys_dept d ON d.id = u.dept_id
      WHERE r.code = ? AND u.status = 1
      ORDER BY u.id
    `,
    [roleCode]
  ).map((row) => ({
    id: row.id,
    username: row.username,
    realName: row.real_name,
    rankLevel: row.rank_level,
    deptName: row.dept_name,
    roles: [roleCode]
  }));
}

export function getDepartmentLeader(deptId) {
  const row = one(
    `
      SELECT u.*, d.name AS dept_name
      FROM sys_dept d
      JOIN sys_user u ON u.id = d.leader_id
      WHERE d.id = ?
    `,
    [deptId]
  );
  return hydrateUser(row);
}

export function getProjectById(projectId) {
  const row = one(
    `
      SELECT
        p.*,
        d.name AS dept_name,
        u.real_name AS manager_name
      FROM project_info p
      LEFT JOIN sys_dept d ON d.id = p.dept_id
      LEFT JOIN sys_user u ON u.id = p.manager_id
      WHERE p.id = ?
    `,
    [projectId]
  );
  if (!row) {
    return null;
  }
  const budgets = getProjectBudgets(projectId, new Date().getFullYear());
  return {
    id: row.id,
    projectNo: row.project_no,
    name: row.name,
    type: row.type,
    status: row.status,
    managerId: row.manager_id,
    managerName: row.manager_name,
    deptId: row.dept_id,
    deptName: row.dept_name,
    startDate: row.start_date,
    endDate: row.end_date,
    totalBudget: roundCurrency(row.total_budget),
    usedBudget: roundCurrency(row.used_budget),
    description: row.description,
    budgets
  };
}

export function listProjects() {
  return query(
    `
      SELECT
        p.id,
        p.project_no,
        p.name,
        p.type,
        p.total_budget,
        p.used_budget,
        p.start_date,
        p.end_date,
        u.real_name AS manager_name
      FROM project_info p
      LEFT JOIN sys_user u ON u.id = p.manager_id
      WHERE p.status = 1
      ORDER BY p.id
    `
  ).map((row) => ({
    id: row.id,
    projectNo: row.project_no,
    name: row.name,
    type: row.type,
    managerName: row.manager_name,
    totalBudget: roundCurrency(row.total_budget),
    usedBudget: roundCurrency(row.used_budget),
    usageRatio: row.total_budget ? Number((row.used_budget / row.total_budget).toFixed(4)) : 0,
    warningLevel: row.total_budget ? getBudgetWarningLevel(row.used_budget / row.total_budget) : 'SAFE',
    startDate: row.start_date,
    endDate: row.end_date
  }));
}

export function getProjectBudgets(projectId, year = new Date().getFullYear()) {
  return query(
    `
      SELECT *
      FROM project_budget
      WHERE project_id = ? AND year = ?
      ORDER BY category
    `,
    [projectId, year]
  ).map((row) => ({
    id: row.id,
    projectId: row.project_id,
    year: row.year,
    category: row.category,
    budgetAmount: roundCurrency(row.budget_amount),
    usedAmount: roundCurrency(row.used_amount),
    usageRatio: row.budget_amount ? Number((row.used_amount / row.budget_amount).toFixed(4)) : 0,
    warningLevel: row.warning_level
  }));
}

export function getProjectBudgetByCategory(projectId, category, year = new Date().getFullYear()) {
  const row = one(
    `
      SELECT *
      FROM project_budget
      WHERE project_id = ? AND year = ? AND category = ?
    `,
    [projectId, year, category]
  );
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    projectId: row.project_id,
    year: row.year,
    category: row.category,
    budgetAmount: roundCurrency(row.budget_amount),
    usedAmount: roundCurrency(row.used_amount),
    warningLevel: row.warning_level
  };
}

export function updateProjectBudgetUsage(projectId, categoryAmounts) {
  const year = new Date().getFullYear();
  for (const [category, amount] of Object.entries(categoryAmounts)) {
    const budget = getProjectBudgetByCategory(projectId, category, year);
    if (!budget) {
      continue;
    }
    const nextUsed = roundCurrency(budget.usedAmount + amount);
    const warning = budget.budgetAmount > 0 ? getBudgetWarningLevel(nextUsed / budget.budgetAmount) : 'SAFE';
    run(
      `
        UPDATE project_budget
        SET used_amount = ?, warning_level = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      [nextUsed, warning, budget.id]
    );
  }

  const totals = one(
    `
      SELECT COALESCE(SUM(used_amount), 0) AS used_amount
      FROM project_budget
      WHERE project_id = ? AND year = ?
    `,
    [projectId, year]
  );
  run(
    `
      UPDATE project_info
      SET used_budget = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [roundCurrency(totals.used_amount), projectId]
  );
}

export function getPrimaryApproverByRole(roleCode) {
  const user = getRoleUsers(roleCode)[0];
  if (!user) {
    throw new HttpError(500, 'APPROVER_NOT_FOUND', `未找到角色 ${roleCode} 对应的审批人`);
  }
  return getUserById(user.id);
}

export function hasRole(actor, ...candidateRoles) {
  return candidateRoles.some((code) => actor.roles.includes(code));
}

export function canAccessExpense(actor, expense) {
  if (!actor || !expense) {
    return false;
  }
  if (hasRole(actor, roles.ADMIN, roles.FINANCE, roles.DIVISION_LEADER, roles.PRESIDENT)) {
    return true;
  }
  if (expense.userId === actor.id) {
    return true;
  }
  if (hasRole(actor, roles.DEPT_MANAGER) && actor.managedDeptId && actor.managedDeptId === expense.deptId) {
    return true;
  }
  if (hasRole(actor, roles.PROJECT_MANAGER) && expense.projectManagerId === actor.id) {
    return true;
  }
  return false;
}

export function listUnreadNotifications(userId) {
  return query(
    `
      SELECT id, type, title, content, business_type, business_id, read_status, send_time
      FROM notification
      WHERE user_id = ? AND read_status = 0
      ORDER BY id DESC
      LIMIT 8
    `,
    [userId]
  ).map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    content: row.content,
    businessType: row.business_type,
    businessId: row.business_id,
    readStatus: row.read_status,
    sendTime: row.send_time
  }));
}

export function markNotificationRead(notificationId, userId) {
  run(
    `
      UPDATE notification
      SET read_status = 1, read_time = CURRENT_TIMESTAMP
      WHERE id = ? AND user_id = ?
    `,
    [notificationId, userId]
  );
}

function presentInvoiceForActor(invoice, actor) {
  const canViewSensitive = actor && (hasAnyRole(actor, roleGroups.invoiceFullAccess) || actor.id === invoice.uploadUserId);
  return {
    ...invoice,
    purchaserTaxNo: canViewSensitive ? invoice.purchaserTaxNo : maskTaxNo(invoice.purchaserTaxNo),
    sellerTaxNo: canViewSensitive ? invoice.sellerTaxNo : maskTaxNo(invoice.sellerTaxNo)
  };
}

export function listInvoices(actor = null, { unlinkedOnly = false } = {}) {
  const rows = query(
    `
      SELECT i.*, u.real_name AS uploader_name
      FROM invoice i
      LEFT JOIN sys_user u ON u.id = i.upload_user_id
      ${
        unlinkedOnly
          ? 'WHERE NOT EXISTS (SELECT 1 FROM expense_item ei WHERE ei.invoice_id = i.id)'
          : ''
      }
      ORDER BY i.id DESC
    `
  );
  const invoices = rows.map((row) => ({
    id: row.id,
    invoiceCode: row.invoice_code,
    invoiceNumber: row.invoice_number,
    invoiceType: row.invoice_type,
    invoiceDate: row.invoice_date,
    totalAmount: roundCurrency(row.total_amount),
    amountWithoutTax: roundCurrency(row.amount_without_tax),
    taxAmount: roundCurrency(row.tax_amount),
    checkCode: row.check_code,
    purchaserName: row.purchaser_name,
    purchaserTaxNo: decryptField(row.purchaser_tax_no),
    sellerName: row.seller_name,
    sellerTaxNo: decryptField(row.seller_tax_no),
    imageUrl: row.image_url,
    ocrResult: parseJson(row.ocr_result, {}),
    verifyStatus: row.verify_status,
    verifyTime: row.verify_time,
    verifyResult: parseJson(row.verify_result, {}),
    duplicateCheckStatus: row.duplicate_check_status,
    duplicateExpenseId: row.duplicate_expense_id,
    uploadUserId: row.upload_user_id,
    uploaderName: row.uploader_name,
    fileRecordId: row.file_record_id
  }));

  const filtered = actor && !hasAnyRole(actor, roleGroups.invoiceFullAccess)
    ? invoices.filter((invoice) => invoice.uploadUserId === actor.id)
    : invoices;

  return filtered.map((invoice) => presentInvoiceForActor(invoice, actor));
}

export function getInvoiceById(invoiceId, actor = null) {
  return listInvoices(actor).find((invoice) => invoice.id === Number(invoiceId)) ?? null;
}
