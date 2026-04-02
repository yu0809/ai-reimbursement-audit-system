export const roles = {
  ADMIN: 'ADMIN',
  AUDITOR: 'AUDITOR',
  EMPLOYEE: 'EMPLOYEE',
  PROJECT_MANAGER: 'PROJECT_MANAGER',
  DEPT_MANAGER: 'DEPT_MANAGER',
  FINANCE: 'FINANCE',
  DIVISION_LEADER: 'DIVISION_LEADER',
  PRESIDENT: 'PRESIDENT'
};

export const expenseStatuses = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVING: 'APPROVING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  COMPLETED: 'COMPLETED',
  WITHDRAWN: 'WITHDRAWN'
};

export const workflowStatuses = {
  RUNNING: 'RUNNING',
  COMPLETED: 'COMPLETED',
  TERMINATED: 'TERMINATED'
};

export const taskStatuses = {
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  TRANSFERRED: 'TRANSFERRED'
};

export const decisionTypes = {
  PASS: 'pass',
  MANUAL: 'manual',
  REJECT: 'reject'
};

export const riskLevels = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL'
};

export const expenseCategories = [
  '交通费',
  '住宿费',
  '伙食补助',
  '公杂费',
  '业务招待费',
  '专家咨询费',
  '会议培训费',
  '材料费',
  '设备费',
  '办公费',
  '其他费用'
];

export const invoiceTypes = [
  '增值税专用发票',
  '增值税普通发票',
  '电子普通发票',
  '火车票',
  '机票行程单',
  '住宿发票',
  '出租车票',
  '财政票据',
  '通用机打发票'
];

export const cityClasses = ['一线城市', '二线城市', '其他城市'];
export const rankLevels = ['普通员工', '部门经理', '院领导'];
export const receptionLevels = ['一般接待', '重要接待', '外事接待'];
export const expertLevels = ['院士', '教授', '其他'];

export const sensitiveExpenseTypes = new Set(['业务招待费', '专家咨询费', '礼品费', '出国费用']);
