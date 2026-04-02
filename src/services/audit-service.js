import { randomUUID } from 'node:crypto';
import { one, query, run } from '../db/database.js';
import { diffObjects, nowIso, stringifyJson } from '../lib/utils.js';
import { sanitizeSensitiveData } from '../lib/masking.js';

export function writeAuditLog({
  actor = null,
  context = null,
  operationType,
  operationDesc,
  businessType = null,
  businessId = null,
  operationData = null,
  result = 'success',
  errorMessage = null
}) {
  run(
    `
      INSERT INTO audit_log (
        log_id, operation_time, operation_type, operation_desc, user_id, user_name,
        user_dept, ip_address, user_agent, business_type, business_id, operation_data,
        result, error_message, session_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      randomUUID(),
      nowIso(),
      operationType,
      operationDesc,
      actor?.id ?? null,
      actor?.realName ?? null,
      actor?.deptName ?? null,
      context?.ip ?? null,
      context?.userAgent ?? null,
      businessType,
      businessId,
      stringifyJson(sanitizeSensitiveData(operationData)),
      result,
      errorMessage,
      actor?.sessionId ?? null
    ]
  );
}

export function writeChangeHistory({
  tableName,
  recordId,
  changeType,
  actor = null,
  before = null,
  after = null,
  reason = null
}) {
  const fieldChanges = sanitizeSensitiveData(diffObjects(before ?? {}, after ?? {}));
  const latest = one(
    `
      SELECT COALESCE(MAX(version_no), 0) AS version_no
      FROM change_history
      WHERE table_name = ? AND record_id = ?
    `,
    [tableName, recordId]
  );
  run(
    `
      INSERT INTO change_history (
        table_name, record_id, change_time, change_type, changed_by, changed_by_name,
        change_reason, field_changes, version_no
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      tableName,
      recordId,
      nowIso(),
      changeType,
      actor?.id ?? null,
      actor?.realName ?? null,
      reason,
      stringifyJson(fieldChanges),
      (latest?.version_no ?? 0) + 1
    ]
  );
}

export function listAuditLogs(limit = 200) {
  return query(
    `
      SELECT *
      FROM audit_log
      ORDER BY id DESC
      LIMIT ?
    `,
    [limit]
  ).map((row) => ({
    id: row.id,
    logId: row.log_id,
    operationTime: row.operation_time,
    operationType: row.operation_type,
    operationDesc: row.operation_desc,
    userId: row.user_id,
    userName: row.user_name,
    userDept: row.user_dept,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    businessType: row.business_type,
    businessId: row.business_id,
    operationData: row.operation_data ? JSON.parse(row.operation_data) : null,
    result: row.result,
    errorMessage: row.error_message,
    sessionId: row.session_id
  }));
}

export function listChangeHistory(tableName = null, recordId = null) {
  const conditions = [];
  const params = [];
  if (tableName) {
    conditions.push('table_name = ?');
    params.push(tableName);
  }
  if (recordId) {
    conditions.push('record_id = ?');
    params.push(recordId);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return query(
    `
      SELECT *
      FROM change_history
      ${where}
      ORDER BY id DESC
      LIMIT 200
    `,
    params
  ).map((row) => ({
    id: row.id,
    tableName: row.table_name,
    recordId: row.record_id,
    changeTime: row.change_time,
    changeType: row.change_type,
    changedBy: row.changed_by,
    changedByName: row.changed_by_name,
    changeReason: row.change_reason,
    fieldChanges: row.field_changes ? JSON.parse(row.field_changes) : [],
    versionNo: row.version_no
  }));
}
