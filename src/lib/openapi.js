export function getOpenApiDocument(baseUrl = 'http://127.0.0.1:3000') {
  return {
    openapi: '3.1.0',
    info: {
      title: 'AI 审核报销单系统 API',
      version: '1.0.0',
      description: '市政设计院 AI 审核报销单系统的本地可运行 API 契约。'
    },
    servers: [{ url: baseUrl }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        }
      }
    },
    paths: {
      '/api/v1/auth/login': { post: { summary: '登录', tags: ['Auth'] } },
      '/api/v1/auth/refresh': { post: { summary: '刷新访问令牌', tags: ['Auth'] } },
      '/api/v1/auth/logout': { post: { summary: '退出登录并吊销刷新令牌', tags: ['Auth'], security: [{ bearerAuth: [] }] } },
      '/api/v1/health': { get: { summary: '综合健康检查', tags: ['Ops'] } },
      '/api/v1/health/liveness': { get: { summary: '存活探针', tags: ['Ops'] } },
      '/api/v1/health/readiness': { get: { summary: '就绪探针', tags: ['Ops'] } },
      '/api/v1/metrics': { get: { summary: 'Prometheus 指标', tags: ['Ops'] } },
      '/api/v1/meta/bootstrap': { get: { summary: '获取前端引导数据', tags: ['Meta'], security: [{ bearerAuth: [] }] } },
      '/api/v1/dashboard/summary': { get: { summary: '工作台摘要', tags: ['Dashboard'], security: [{ bearerAuth: [] }] } },
      '/api/v1/expenses': {
        get: { summary: '查询报销单列表', tags: ['Expense'], security: [{ bearerAuth: [] }] },
        post: { summary: '创建报销单', tags: ['Expense'], security: [{ bearerAuth: [] }] }
      },
      '/api/v1/expenses/{id}': {
        get: { summary: '查询报销单详情', tags: ['Expense'], security: [{ bearerAuth: [] }] },
        put: { summary: '更新报销单', tags: ['Expense'], security: [{ bearerAuth: [] }] },
        delete: { summary: '删除报销单', tags: ['Expense'], security: [{ bearerAuth: [] }] }
      },
      '/api/v1/expenses/{id}/ai-review': { post: { summary: '执行 Kimi AI 预审', tags: ['Expense'], security: [{ bearerAuth: [] }] } },
      '/api/v1/expenses/{id}/submit': { post: { summary: '提交报销单', tags: ['Expense'], security: [{ bearerAuth: [] }] } },
      '/api/v1/expenses/{id}/withdraw': { post: { summary: '撤回报销单', tags: ['Expense'], security: [{ bearerAuth: [] }] } },
      '/api/v1/invoices': { get: { summary: '查询发票池', tags: ['Invoice'], security: [{ bearerAuth: [] }] } },
      '/api/v1/invoices/upload': { post: { summary: '上传发票', tags: ['Invoice'], security: [{ bearerAuth: [] }] } },
      '/api/v1/invoices/ocr': { post: { summary: 'OCR 解析发票文本', tags: ['Invoice'], security: [{ bearerAuth: [] }] } },
      '/api/v1/invoices/verify': { post: { summary: '执行发票验真', tags: ['Invoice'], security: [{ bearerAuth: [] }] } },
      '/api/v1/approvals/todo': { get: { summary: '查询待审批任务', tags: ['Approval'], security: [{ bearerAuth: [] }] } },
      '/api/v1/approvals/{id}/approve': { post: { summary: '审批通过', tags: ['Approval'], security: [{ bearerAuth: [] }] } },
      '/api/v1/approvals/{id}/reject': { post: { summary: '审批驳回', tags: ['Approval'], security: [{ bearerAuth: [] }] } },
      '/api/v1/approvals/{id}/transfer': { post: { summary: '审批转交', tags: ['Approval'], security: [{ bearerAuth: [] }] } },
      '/api/v1/reports/overview': { get: { summary: '统计报表概览', tags: ['Report'], security: [{ bearerAuth: [] }] } },
      '/api/v1/audit/logs': { get: { summary: '审计日志', tags: ['Audit'], security: [{ bearerAuth: [] }] } },
      '/api/v1/audit/changes': { get: { summary: '数据变更历史', tags: ['Audit'], security: [{ bearerAuth: [] }] } }
    }
  };
}
