import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  created,
  fail,
  getRequestContext,
  ok,
  parseUrl,
  readJsonBody,
  serveStaticFile,
  HttpError
} from './lib/http.js';
import { authenticateRequest, login } from './services/auth-service.js';
import { getBootstrapData } from './services/meta-service.js';
import { getDashboardSummary } from './services/dashboard-service.js';
import {
  createExpense,
  deleteExpense,
  getExpenseById,
  listExpenses,
  runExpenseAiReview,
  submitExpense,
  updateExpense,
  withdrawExpense
} from './services/expense-service.js';
import { createInvoice, getInvoice, getInvoicePool, ocrInvoice, verifyInvoice } from './services/invoice-service.js';
import { approveTask, getApprovalHistory, listTodoTasks, rejectTask, transferTask } from './services/workflow-service.js';
import { getReportOverview } from './services/report-service.js';
import { listAuditLogs, listChangeHistory } from './services/audit-service.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(__dirname, '../public');

function parseId(pathname, pattern, key = 'id') {
  const match = pathname.match(pattern);
  return match?.groups?.[key] ? Number(match.groups[key]) : null;
}

async function handleApiRequest(req, res, pathname, context) {
  if (pathname === '/api/v1/auth/login' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const result = login(body.username, body.password, context);
    return ok(res, result);
  }

  if (pathname === '/api/v1/health' && req.method === 'GET') {
    return ok(res, { status: 'ok' });
  }

  const actor = authenticateRequest(req);
  const routeBody = ['POST', 'PUT'].includes(req.method) ? await readJsonBody(req) : null;

  if (pathname === '/api/v1/meta/bootstrap' && req.method === 'GET') {
    return ok(res, getBootstrapData(actor));
  }
  if (pathname === '/api/v1/dashboard/summary' && req.method === 'GET') {
    return ok(res, getDashboardSummary(actor));
  }
  if (pathname === '/api/v1/expenses' && req.method === 'GET') {
    return ok(res, listExpenses(actor));
  }
  if (pathname === '/api/v1/expenses' && req.method === 'POST') {
    return created(res, createExpense(routeBody, actor, context));
  }
  if (/^\/api\/v1\/expenses\/(?<id>\d+)$/.test(pathname) && req.method === 'GET') {
    return ok(res, getExpenseById(parseId(pathname, /^\/api\/v1\/expenses\/(?<id>\d+)$/), actor));
  }
  if (/^\/api\/v1\/expenses\/(?<id>\d+)$/.test(pathname) && req.method === 'PUT') {
    return ok(res, updateExpense(parseId(pathname, /^\/api\/v1\/expenses\/(?<id>\d+)$/), routeBody, actor, context));
  }
  if (/^\/api\/v1\/expenses\/(?<id>\d+)$/.test(pathname) && req.method === 'DELETE') {
    deleteExpense(parseId(pathname, /^\/api\/v1\/expenses\/(?<id>\d+)$/), actor, context);
    res.writeHead(204);
    return res.end();
  }
  if (/^\/api\/v1\/expenses\/(?<id>\d+)\/submit$/.test(pathname) && req.method === 'POST') {
    return ok(res, await submitExpense(parseId(pathname, /^\/api\/v1\/expenses\/(?<id>\d+)\/submit$/), actor, context));
  }
  if (/^\/api\/v1\/expenses\/(?<id>\d+)\/withdraw$/.test(pathname) && req.method === 'POST') {
    return ok(res, withdrawExpense(parseId(pathname, /^\/api\/v1\/expenses\/(?<id>\d+)\/withdraw$/), actor, context));
  }
  if (/^\/api\/v1\/expenses\/(?<id>\d+)\/ai-review$/.test(pathname) && req.method === 'POST') {
    return ok(res, await runExpenseAiReview(parseId(pathname, /^\/api\/v1\/expenses\/(?<id>\d+)\/ai-review$/), actor, context));
  }

  if (pathname === '/api/v1/invoices' && req.method === 'GET') {
    return ok(res, getInvoicePool(actor));
  }
  if (pathname === '/api/v1/invoices/upload' && req.method === 'POST') {
    return created(res, createInvoice(routeBody, actor, context));
  }
  if (pathname === '/api/v1/invoices/ocr' && req.method === 'POST') {
    return ok(res, ocrInvoice(routeBody));
  }
  if (pathname === '/api/v1/invoices/verify' && req.method === 'POST') {
    return ok(res, verifyInvoice(routeBody.invoiceId, actor, context));
  }
  if (/^\/api\/v1\/invoices\/(?<id>\d+)$/.test(pathname) && req.method === 'GET') {
    return ok(res, getInvoice(parseId(pathname, /^\/api\/v1\/invoices\/(?<id>\d+)$/), actor));
  }

  if (pathname === '/api/v1/approvals/todo' && req.method === 'GET') {
    return ok(res, listTodoTasks(actor));
  }
  if (/^\/api\/v1\/approvals\/(?<id>\d+)\/history$/.test(pathname) && req.method === 'GET') {
    return ok(res, getApprovalHistory(parseId(pathname, /^\/api\/v1\/approvals\/(?<id>\d+)\/history$/)));
  }
  if (/^\/api\/v1\/approvals\/(?<id>\d+)\/approve$/.test(pathname) && req.method === 'POST') {
    return ok(
      res,
      approveTask(parseId(pathname, /^\/api\/v1\/approvals\/(?<id>\d+)\/approve$/), actor, routeBody.comment ?? '同意', context)
    );
  }
  if (/^\/api\/v1\/approvals\/(?<id>\d+)\/reject$/.test(pathname) && req.method === 'POST') {
    return ok(
      res,
      rejectTask(parseId(pathname, /^\/api\/v1\/approvals\/(?<id>\d+)\/reject$/), actor, routeBody.comment ?? '驳回', context)
    );
  }
  if (/^\/api\/v1\/approvals\/(?<id>\d+)\/transfer$/.test(pathname) && req.method === 'POST') {
    return ok(
      res,
      transferTask(
        parseId(pathname, /^\/api\/v1\/approvals\/(?<id>\d+)\/transfer$/),
        Number(routeBody.targetUserId),
        actor,
        routeBody.comment ?? '转交处理',
        context
      )
    );
  }

  if (pathname === '/api/v1/reports/overview' && req.method === 'GET') {
    return ok(res, getReportOverview(actor));
  }
  if (pathname === '/api/v1/audit/logs' && req.method === 'GET') {
    return ok(res, listAuditLogs());
  }
  if (pathname === '/api/v1/audit/changes' && req.method === 'GET') {
    return ok(res, listChangeHistory());
  }

  throw new HttpError(404, 'NOT_FOUND', '接口不存在');
}

export async function requestHandler(req, res) {
  const context = getRequestContext(req);
  const { pathname } = parseUrl(req);

  try {
    if (pathname.startsWith('/api/')) {
      return await handleApiRequest(req, res, pathname, context);
    }

    if (pathname.startsWith('/uploads/')) {
      const servedUpload = serveStaticFile(res, resolve(publicDir, '../data'), pathname.replace('/uploads', 'uploads'));
      if (servedUpload) {
        return;
      }
    }

    const served = serveStaticFile(res, publicDir, pathname === '/' ? '/index.html' : pathname);
    if (!served) {
      serveStaticFile(res, publicDir, '/index.html');
    }
  } catch (error) {
    fail(res, error);
  }
}

export function createAppServer() {
  return createServer(requestHandler);
}
