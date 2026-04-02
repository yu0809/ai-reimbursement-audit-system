import {
  cityClasses,
  expenseCategories,
  expertLevels,
  invoiceTypes,
  rankLevels,
  receptionLevels
} from '../constants.js';
import { listProjects, listUsers } from './reference-service.js';
import { getUiPermissions } from '../lib/access.js';
import { config } from '../config.js';

export function getBootstrapData(actor) {
  const permissions = getUiPermissions(actor);
  return {
    currentUser: actor,
    permissions,
    features: {
      aiPreviewAvailable: true,
      kimiConfigured: config.llmEnabled && Boolean(config.kimiApiKey),
      taxVerificationMode: 'mock'
    },
    dictionaries: {
      expenseCategories,
      invoiceTypes,
      cityClasses,
      rankLevels,
      receptionLevels,
      expertLevels
    },
    projects: listProjects(),
    users: permissions.canTransferApproval ? listUsers(actor) : [actor],
    demoAccounts: config.enableDemoAccounts
      ? [
          { username: 'admin', password: 'Admin@123', role: '系统管理员' },
          { username: 'zhangsan', password: 'Admin@123', role: '普通员工' },
          { username: 'chenfinance', password: 'Admin@123', role: '财务审核' },
          { username: 'sunleader', password: 'Admin@123', role: '分管领导' },
          { username: 'audituser', password: 'Admin@123', role: '审计员' }
        ]
      : []
  };
}
