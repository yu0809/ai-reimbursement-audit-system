import { roundCurrency } from '../lib/utils.js';
import { listExpenseAggregates } from './expense-query-service.js';
import { listProjects } from './reference-service.js';

function monthLabel(dateString) {
  return dateString?.slice(0, 7) ?? '未知月份';
}

export function getReportOverview(actor) {
  const expenses = listExpenseAggregates(actor);
  const projects = listProjects();

  const totalAmount = roundCurrency(expenses.reduce((sum, item) => sum + item.totalAmount, 0));
  const averageAmount = expenses.length ? roundCurrency(totalAmount / expenses.length) : 0;
  const categoryDistributionMap = new Map();
  const monthlyTrendMap = new Map();
  const deptRankMap = new Map();

  for (const expense of expenses) {
    categoryDistributionMap.set(expense.expenseType, roundCurrency((categoryDistributionMap.get(expense.expenseType) ?? 0) + expense.totalAmount));
    monthlyTrendMap.set(monthLabel(expense.expenseDate), roundCurrency((monthlyTrendMap.get(monthLabel(expense.expenseDate)) ?? 0) + expense.totalAmount));
    const existing = deptRankMap.get(expense.deptName) ?? { deptName: expense.deptName, totalAmount: 0, count: 0 };
    existing.totalAmount = roundCurrency(existing.totalAmount + expense.totalAmount);
    existing.count += 1;
    deptRankMap.set(expense.deptName, existing);
  }

  const categoryDistribution = [...categoryDistributionMap.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  const monthlyTrend = [...monthlyTrendMap.entries()]
    .map(([month, amount]) => ({ month, amount }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const deptRanking = [...deptRankMap.values()]
    .map((item) => ({
      ...item,
      averageAmount: item.count ? roundCurrency(item.totalAmount / item.count) : 0
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount);

  return {
    kpis: {
      totalAmount,
      expenseCount: expenses.length,
      averageAmount,
      approvalLeadTimeDays: 1.8
    },
    categoryDistribution,
    monthlyTrend,
    deptRanking,
    projectBudgets: projects
  };
}
