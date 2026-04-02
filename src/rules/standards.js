import { riskLevels, sensitiveExpenseTypes } from '../constants.js';

const accommodationBase = {
  一线城市: {
    普通员工: 400,
    部门经理: 500,
    院领导: 800
  },
  二线城市: {
    普通员工: 300,
    部门经理: 400,
    院领导: 600
  },
  其他城市: {
    普通员工: 250,
    部门经理: 350,
    院领导: 500
  }
};

export const travelStandards = {
  mealAllowancePerDay: 100,
  miscAllowancePerDay: 80,
  accommodationBase,
  flightSeatLimit: {
    普通员工: ['经济舱'],
    部门经理: ['经济舱'],
    院领导: ['经济舱', '商务舱']
  },
  trainSeatLimit: {
    普通员工: ['二等座', '硬卧'],
    部门经理: ['二等座', '一等座', '硬卧', '软卧'],
    院领导: ['二等座', '一等座', '软卧', '商务座']
  }
};

export const entertainmentStandards = {
  一般接待: { perPerson: 150, maxCompanions: 3 },
  重要接待: { perPerson: 300, ratio: 1 },
  外事接待: { perPerson: 500, ratio: 1 }
};

export const expertFeeStandards = {
  院士: 5000,
  教授: 3000,
  其他: 1500
};

export const budgetThresholds = {
  yellow: 0.8,
  orange: 0.9,
  red: 0.95,
  exceed: 1
};

export const workflowRules = {
  routeKey: 'expense-approval',
  dueDays: {
    project_review: 2,
    dept_review: 3,
    finance_review: 3,
    division_review: 5,
    president_review: 7
  }
};

export function getAccommodationLimit(rankLevel, cityClass, metadata = {}) {
  const normalizedRank = accommodationBase[cityClass]?.[rankLevel] ? rankLevel : '普通员工';
  let limit = accommodationBase[cityClass]?.[normalizedRank] ?? accommodationBase['其他城市']['普通员工'];
  if (metadata.peakSeason) {
    limit *= 1.2;
  }
  if (metadata.sharedRoom) {
    limit *= 1.3;
  }
  return limit;
}

export function getBudgetWarningLevel(usageRatio) {
  if (usageRatio >= budgetThresholds.exceed) {
    return 'BLOCK';
  }
  if (usageRatio >= budgetThresholds.red) {
    return 'RED';
  }
  if (usageRatio >= budgetThresholds.orange) {
    return 'ORANGE';
  }
  if (usageRatio >= budgetThresholds.yellow) {
    return 'YELLOW';
  }
  return 'SAFE';
}

export function getTransportViolation(rankLevel, transportType, seatClass) {
  if (!transportType || !seatClass) {
    return null;
  }
  if (transportType === '飞机') {
    const allowed = travelStandards.flightSeatLimit[rankLevel] ?? travelStandards.flightSeatLimit['普通员工'];
    if (!allowed.includes(seatClass)) {
      return `当前职级不允许报销 ${seatClass}。`;
    }
  }
  if (transportType === '火车' || transportType === '高铁') {
    const allowed = travelStandards.trainSeatLimit[rankLevel] ?? travelStandards.trainSeatLimit['普通员工'];
    if (!allowed.includes(seatClass)) {
      return `当前职级不允许报销 ${seatClass}。`;
    }
  }
  return null;
}

export function isSensitiveExpense(expenseType, itemCategory) {
  return sensitiveExpenseTypes.has(expenseType) || sensitiveExpenseTypes.has(itemCategory);
}

export function scoreSeverity(score) {
  if (score <= 55) {
    return riskLevels.CRITICAL;
  }
  if (score <= 70) {
    return riskLevels.HIGH;
  }
  if (score <= 85) {
    return riskLevels.MEDIUM;
  }
  return riskLevels.LOW;
}
