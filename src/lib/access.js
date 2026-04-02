import { HttpError } from './http.js';
import { roles } from '../constants.js';

export const roleGroups = {
  approver: [roles.ADMIN, roles.FINANCE, roles.PROJECT_MANAGER, roles.DEPT_MANAGER, roles.DIVISION_LEADER, roles.PRESIDENT],
  reporting: [roles.ADMIN, roles.AUDITOR, roles.FINANCE, roles.PROJECT_MANAGER, roles.DEPT_MANAGER, roles.DIVISION_LEADER, roles.PRESIDENT],
  audit: [roles.ADMIN, roles.AUDITOR, roles.FINANCE],
  invoiceFullAccess: [roles.ADMIN, roles.AUDITOR, roles.FINANCE, roles.DEPT_MANAGER, roles.DIVISION_LEADER, roles.PRESIDENT]
};

export function hasAnyRole(actor, candidateRoles = []) {
  return candidateRoles.some((roleCode) => actor?.roles?.includes(roleCode));
}

export function requireRoles(actor, candidateRoles, message = '当前用户无权访问该资源') {
  if (!hasAnyRole(actor, candidateRoles)) {
    throw new HttpError(403, 'FORBIDDEN', message);
  }
}

export function getUiPermissions(actor) {
  return {
    canApprove: hasAnyRole(actor, roleGroups.approver),
    canViewReports: hasAnyRole(actor, roleGroups.reporting),
    canViewAudit: hasAnyRole(actor, roleGroups.audit),
    canViewFullInvoicePool: hasAnyRole(actor, roleGroups.invoiceFullAccess),
    canTransferApproval: hasAnyRole(actor, roleGroups.approver)
  };
}
