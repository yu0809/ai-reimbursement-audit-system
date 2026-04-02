import { expenseStatuses } from '../constants.js';
import { listExpenseAggregates } from './expense-query-service.js';
import { listTodoTasks } from './workflow-service.js';
import { listProjects, listUnreadNotifications } from './reference-service.js';

export function getDashboardSummary(actor) {
  const expenses = listExpenseAggregates(actor);
  const todoTasks = listTodoTasks(actor);
  const notifications = listUnreadNotifications(actor.id);
  const projects = listProjects();

  return {
    stats: {
      draft: expenses.filter((item) => item.status === expenseStatuses.DRAFT).length,
      approving: expenses.filter((item) => item.status === expenseStatuses.APPROVING).length,
      approved: expenses.filter((item) => item.status === expenseStatuses.APPROVED).length,
      rejected: expenses.filter((item) => item.status === expenseStatuses.REJECTED).length,
      totalAmount: expenses.reduce((sum, item) => sum + item.totalAmount, 0),
      todoCount: todoTasks.length
    },
    recentExpenses: expenses.slice(0, 8),
    todoTasks,
    notifications,
    budgetAlerts: projects.filter((project) => project.warningLevel !== 'SAFE').slice(0, 6)
  };
}
