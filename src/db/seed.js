import { hashPassword } from '../lib/security.js';
import { roles } from '../constants.js';
import { encryptField } from '../lib/field-crypto.js';

export function seedDatabase(db) {
  const count = db.prepare('SELECT COUNT(*) AS count FROM sys_user').get().count;
  if (count > 0) {
    return;
  }

  const password = hashPassword('Admin@123');

  db.exec('BEGIN');
  try {
    db.exec(`
      INSERT INTO sys_dept (id, parent_id, name, code, sort_order) VALUES
        (1, 0, '道路设计所', 'ROAD_DESIGN', 1),
        (2, 0, '桥梁设计所', 'BRIDGE_DESIGN', 2),
        (3, 0, '财务核算部', 'FINANCE_DEPT', 3),
        (4, 0, '综合办公室', 'GENERAL_OFFICE', 4),
        (5, 0, '院领导班子', 'INSTITUTE_LEADERSHIP', 5);

      INSERT INTO sys_role (id, code, name, description, data_scope) VALUES
        (1, '${roles.ADMIN}', '系统管理员', '全局管理', 'ALL'),
        (2, '${roles.AUDITOR}', '审计人员', '审计和只读查看', 'ALL'),
        (3, '${roles.EMPLOYEE}', '普通员工', '个人报销提交', 'SELF'),
        (4, '${roles.PROJECT_MANAGER}', '项目负责人', '项目级审批', 'PROJECT'),
        (5, '${roles.DEPT_MANAGER}', '部门负责人', '部门级审批', 'DEPT'),
        (6, '${roles.FINANCE}', '财务审核', '财务复核与付款', 'ALL'),
        (7, '${roles.DIVISION_LEADER}', '分管领导', '大额与敏感费用审批', 'ALL'),
        (8, '${roles.PRESIDENT}', '院领导', '重大事项终审', 'ALL');
    `);

    const userStmt = db.prepare(`
      INSERT INTO sys_user (
        id, username, password_hash, real_name, email, phone, dept_id, position,
        employee_no, rank_level, managed_dept_id, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const users = [
      [1, 'admin', password, '系统管理员', encryptField('admin@example.com'), encryptField('13800000001'), 4, '系统管理员', 'A0001', '院领导', 4],
      [2, 'zhangsan', password, '张三', encryptField('zhangsan@example.com'), encryptField('13800000002'), 1, '设计工程师', 'E0002', '普通员工', null],
      [3, 'wangpm', password, '王经理', encryptField('wangpm@example.com'), encryptField('13800000003'), 1, '项目负责人', 'M0003', '部门经理', null],
      [4, 'lidept', password, '李主任', encryptField('lidept@example.com'), encryptField('13800000004'), 1, '部门主任', 'D0004', '部门经理', 1],
      [5, 'chenfinance', password, '陈财务', encryptField('chenfinance@example.com'), encryptField('13800000005'), 3, '财务经理', 'F0005', '部门经理', 3],
      [6, 'sunleader', password, '孙副院长', encryptField('sunleader@example.com'), encryptField('13800000006'), 5, '分管领导', 'L0006', '院领导', 5],
      [7, 'zhoupresident', password, '周院长', encryptField('zhoupresident@example.com'), encryptField('13800000007'), 5, '院长', 'P0007', '院领导', 5],
      [8, 'audituser', password, '审计员', encryptField('audit@example.com'), encryptField('13800000008'), 4, '内部审计', 'U0008', '部门经理', 4]
    ];
    for (const user of users) {
      userStmt.run(...user);
    }

    db.exec(`
      UPDATE sys_dept SET leader_id = 4 WHERE id = 1;
      UPDATE sys_dept SET leader_id = 5 WHERE id = 3;
      UPDATE sys_dept SET leader_id = 7 WHERE id = 5;

      INSERT INTO sys_user_role (user_id, role_id) VALUES
        (1, 1),
        (8, 2),
        (2, 3),
        (3, 3),
        (3, 4),
        (4, 5),
        (5, 6),
        (6, 7),
        (7, 8);

      INSERT INTO project_info (
        id, project_no, name, type, status, manager_id, dept_id, start_date, end_date,
        total_budget, used_budget, description
      ) VALUES
        (1, 'PJT-2026-001', '城市道路升级改造项目', '道路设计', 1, 3, 1, '2026-01-01', '2026-12-31', 200000, 68400, '道路升级改造、现场勘察与专家评审'),
        (2, 'PJT-2026-002', '桥梁养护评估项目', '桥梁设计', 1, 3, 2, '2026-02-01', '2026-11-30', 120000, 45200, '桥梁检测、咨询及差旅费用');

      INSERT INTO project_member (project_id, user_id, role) VALUES
        (1, 2, '设计工程师'),
        (1, 3, '项目负责人'),
        (1, 4, '部门负责人'),
        (2, 3, '项目负责人');

      INSERT INTO project_budget (project_id, year, category, budget_amount, used_amount, warning_level) VALUES
        (1, 2026, '交通费', 30000, 9800, 'SAFE'),
        (1, 2026, '住宿费', 20000, 6800, 'SAFE'),
        (1, 2026, '业务招待费', 10000, 7200, 'YELLOW'),
        (1, 2026, '专家咨询费', 15000, 4200, 'SAFE'),
        (1, 2026, '会议培训费', 18000, 9600, 'YELLOW'),
        (1, 2026, '材料费', 50000, 21200, 'SAFE'),
        (1, 2026, '设备费', 45000, 9600, 'SAFE'),
        (2, 2026, '交通费', 18000, 7200, 'SAFE'),
        (2, 2026, '住宿费', 15000, 5300, 'SAFE'),
        (2, 2026, '专家咨询费', 22000, 10200, 'YELLOW');

      INSERT INTO invoice (
        id, invoice_code, invoice_number, invoice_type, invoice_date, total_amount,
        amount_without_tax, tax_amount, check_code, purchaser_name, purchaser_tax_no,
        seller_name, seller_tax_no, verify_status, verify_time, verify_result,
        duplicate_check_status, upload_user_id
      ) VALUES
        (1, '031001900211', '87654321', '火车票', '2026-03-05', 860, 860, 0, '123456', '市政设计院', '${encryptField('91310101MA1FAKE998')}', '中国铁路', '${encryptField('TAX-RAIL-001')}', 2, CURRENT_TIMESTAMP, '{"result":"真票","channel":"mock"}', 1, 2),
        (2, '044002000111', '12345678', '住宿发票', '2026-03-06', 380, 358.49, 21.51, '999888', '市政设计院', '${encryptField('91310101MA1FAKE998')}', '虹桥商务酒店', '${encryptField('TAX-HOTEL-001')}', 2, CURRENT_TIMESTAMP, '{"result":"真票","channel":"mock"}', 1, 2),
        (3, '044002000222', '11223344', '增值税普通发票', '2026-03-10', 1200, 1200, 0, '556677', '市政设计院', '${encryptField('91310101MA1FAKE998')}', '城市餐饮服务有限公司', '${encryptField('TAX-FOOD-001')}', 2, CURRENT_TIMESTAMP, '{"result":"真票","channel":"mock"}', 1, 2),
        (4, '044002000333', '99887766', '电子普通发票', '2026-03-12', 3000, 3000, 0, '223344', '市政设计院', '${encryptField('91310101MA1FAKE998')}', '技术咨询服务有限公司', '${encryptField('TAX-CONSULT-001')}', 2, CURRENT_TIMESTAMP, '{"result":"真票","channel":"mock"}', 1, 2),
        (5, '044002000333', '99887767', '电子普通发票', '2025-08-10', 600, 600, 0, '778899', '其他单位', '${encryptField('999999999999999999')}', '打印中心', '${encryptField('TAX-PRINT-001')}', 4, CURRENT_TIMESTAMP, '{"result":"验真失败","channel":"mock"}', 1, 2);
    `);

    db.exec(`
      INSERT INTO expense (
        id, expense_no, user_id, dept_id, project_id, expense_date, total_amount, invoice_amount,
        status, expense_type, remark, submit_time, complete_time, ai_review_status, ai_review_score,
        ai_risk_level, ai_decision, budget_warning_level
      ) VALUES
        (1, 'BX20260315001', 2, 1, 1, '2026-03-15', 1240, 1240, 'DRAFT', '差旅费', '道路现场勘察差旅费用，待补充说明。', NULL, NULL, 0, NULL, NULL, NULL, NULL),
        (2, 'BX20260316002', 2, 1, 1, '2026-03-16', 1240, 1240, 'APPROVING', '差旅费', '道路升级改造项目勘察报销。', '2026-03-16T09:30:00.000Z', NULL, 2, 92, 'LOW', 'pass', 'SAFE'),
        (3, 'BX20260312003', 2, 1, 1, '2026-03-12', 1200, 1200, 'APPROVED', '业务招待费', '项目评审接待费用。', '2026-03-12T08:00:00.000Z', '2026-03-14T16:00:00.000Z', 2, 86, 'MEDIUM', 'manual', 'YELLOW'),
        (4, 'BX20260308004', 2, 1, 1, '2026-03-08', 600, 600, 'REJECTED', '办公费', '打印材料费用，发票抬头不符。', '2026-03-08T08:00:00.000Z', NULL, 3, 52, 'HIGH', 'reject', 'SAFE');

      INSERT INTO expense_item (
        expense_id, seq_no, category, sub_category, amount, invoice_id, expense_date,
        description, start_place, end_place, metadata_json
      ) VALUES
        (1, 1, '交通费', '火车', 860, 1, '2026-03-05', '上海至南京现场勘察往返车票', '上海', '南京', '{"transportType":"火车","seatClass":"二等座"}'),
        (1, 2, '住宿费', '酒店', 380, 2, '2026-03-06', '勘察期间住宿', NULL, NULL, '{"cityClass":"二线城市","nights":1,"peakSeason":false}'),
        (2, 1, '交通费', '火车', 860, 1, '2026-03-05', '上海至南京现场勘察往返车票', '上海', '南京', '{"transportType":"火车","seatClass":"二等座"}'),
        (2, 2, '住宿费', '酒店', 380, 2, '2026-03-06', '勘察期间住宿', NULL, NULL, '{"cityClass":"二线城市","nights":1,"peakSeason":false}'),
        (3, 1, '业务招待费', '重要接待', 1200, 3, '2026-03-10', '项目评审接待', NULL, NULL, '{"receptionLevel":"重要接待","attendeeCount":4,"internalCompanions":3,"hasAlcohol":false}'),
        (4, 1, '办公费', '打印费', 600, 5, '2026-03-08', '打印项目汇报材料', NULL, NULL, '{"remark":"发票抬头存在异常"}');

      INSERT INTO ai_review_result (
        expense_id, review_type, status, overall_score, risk_level, rule_check_result,
        ml_prediction, issues, suggestions, decision, processing_time_ms, model_version
      ) VALUES
        (2, 'RULE', 1, 92, 'LOW', '{"passed":7,"warning":0,"failed":0}', '{"frequencyRisk":"LOW","amountOutlier":false}', '[]', '["流程建议通过","按标准入住二线城市酒店"]', 'pass', 31, 'rule-engine-1.0'),
        (3, 'RULE', 1, 86, 'MEDIUM', '{"passed":6,"warning":1,"failed":0}', '{"frequencyRisk":"LOW","amountOutlier":false}', '[{"code":"ENTERTAINMENT_ESCALATE","level":"MEDIUM","message":"业务招待费属于敏感类别，建议保留接待清单。"}]', '["保留接待名单与议程说明"]', 'manual', 45, 'rule-engine-1.0'),
        (4, 'RULE', 1, 52, 'HIGH', '{"passed":3,"warning":0,"failed":2}', '{"frequencyRisk":"LOW","amountOutlier":false}', '[{"code":"INVOICE_TITLE_MISMATCH","level":"HIGH","message":"发票抬头与单位名称不一致。"},{"code":"INVOICE_VERIFY_FAILED","level":"HIGH","message":"发票验真失败。"}]', '["请更换合规发票","补充情况说明"]', 'reject', 38, 'rule-engine-1.0');

      INSERT INTO workflow_instance (
        id, workflow_key, business_key, business_type, status, start_time,
        start_user_id, current_node_id, variables
      ) VALUES
        (1, 'expense-approval', 'BX20260316002', 'EXPENSE', 'RUNNING', '2026-03-16T09:30:00.000Z', 2, 'finance_review', '{"risk":"LOW","amount":1240}'),
        (2, 'expense-approval', 'BX20260312003', 'EXPENSE', 'COMPLETED', '2026-03-12T08:00:00.000Z', 2, 'completed', '{"risk":"MEDIUM","amount":1200}');

      UPDATE expense SET workflow_instance_id = 1 WHERE id = 2;
      UPDATE expense SET workflow_instance_id = 2 WHERE id = 3;

      INSERT INTO workflow_task (
        id, instance_id, expense_id, node_id, node_name, approval_level, assignee_id, status,
        action, due_time, claim_time, complete_time
      ) VALUES
        (1, 1, 2, 'project_review', '项目负责人审核', 'PROJECT', 3, 'COMPLETED', 'APPROVE', '2026-03-18T23:59:59.000Z', '2026-03-16T10:00:00.000Z', '2026-03-16T11:00:00.000Z'),
        (2, 1, 2, 'dept_review', '部门负责人审批', 'DEPT', 4, 'COMPLETED', 'APPROVE', '2026-03-19T23:59:59.000Z', '2026-03-16T11:00:00.000Z', '2026-03-17T09:00:00.000Z'),
        (3, 1, 2, 'finance_review', '财务复核', 'FINANCE', 5, 'PENDING', NULL, '2026-03-20T23:59:59.000Z', NULL, NULL);

      INSERT INTO workflow_history (
        instance_id, task_id, expense_id, node_id, node_name, assignee_id,
        action, comment, variables, action_time
      ) VALUES
        (1, 1, 2, 'project_review', '项目负责人审核', 3, 'APPROVE', '与项目相关，情况属实。', '{"step":1}', '2026-03-16T11:00:00.000Z'),
        (1, 2, 2, 'dept_review', '部门负责人审批', 4, 'APPROVE', '预算内，予以通过。', '{"step":2}', '2026-03-17T09:00:00.000Z'),
        (2, NULL, 3, 'completed', '流程完成', 5, 'APPROVE', '财务已完成支付。', '{"step":"completed"}', '2026-03-14T16:00:00.000Z');

      INSERT INTO notification (
        user_id, type, title, content, business_type, business_id, read_status
      ) VALUES
        (5, 'TODO', '待办审批：BX20260316002', '张三提交了一笔差旅费报销，等待财务复核。', 'EXPENSE', 2, 0),
        (2, 'SYSTEM', '报销单 BX20260312003 已通过', '您的业务招待费报销已完成审批。', 'EXPENSE', 3, 1);
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
