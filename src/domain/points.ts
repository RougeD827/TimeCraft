import type { PointEntryType, PointLedgerEntry } from './types';

/** 积分账本余额与收支汇总 */
export interface PointSummary {
  /** 当前总积分（所有流水 delta 求和） */
  totalBalance: number;
  /** 累计获得正分 */
  totalEarned: number;
  /** 累计扣减/消费负分的绝对值（>= 0） */
  totalDeducted: number;
}

/** 汇总积分账本余额与收支 */
export function calculatePointSummary(entries: PointLedgerEntry[]): PointSummary {
  let totalBalance = 0;
  let totalEarned = 0;
  let totalDeducted = 0;

  for (const entry of entries) {
    totalBalance += entry.delta;
    if (entry.delta > 0) {
      totalEarned += entry.delta;
    } else if (entry.delta < 0) {
      totalDeducted += -entry.delta;
    }
  }

  return { totalBalance, totalEarned, totalDeducted };
}

/** 判断指定周期（如 "2026-12-28" 或 "2026-W52"）是否已经结算过同类积分（防重复发奖） */
export function hasSettledPeriod(
  entries: PointLedgerEntry[],
  relatedPeriod: string,
  type?: PointEntryType,
): boolean {
  return entries.some(
    (entry) =>
      entry.relatedPeriod === relatedPeriod &&
      (type === undefined || entry.type === type),
  );
}

/**
 * 根据计划达成率与娱乐超时分钟数，给出温和透明的参考积分建议（家长最终可手动微调）
 * 规则：
 * - 基础分：complianceRate >= 90 得 +10；>= 75 得 +5；>= 60 得 +2；< 60 得 0
 * - 娱乐超时扣分：entertainmentOvertimeMinutes >= 30 扣 Math.floor(entertainmentOvertimeMinutes / 30) * 2
 * - 最终建议 delta = 基础分 - 娱乐超时扣分
 */
export function suggestPeriodPoints(
  complianceRate: number,
  entertainmentOvertimeMinutes: number,
): { delta: number; reason: string } {
  let basePoints = 0;
  if (complianceRate >= 90) {
    basePoints = 10;
  } else if (complianceRate >= 75) {
    basePoints = 5;
  } else if (complianceRate >= 60) {
    basePoints = 2;
  }

  let overtimeDeduction = 0;
  if (entertainmentOvertimeMinutes >= 30) {
    overtimeDeduction = Math.floor(entertainmentOvertimeMinutes / 30) * 2;
  }

  const delta = basePoints - overtimeDeduction;

  const reasonParts: string[] = [
    `计划达成率 ${complianceRate}%，基础奖励 +${basePoints} 分`,
  ];
  if (overtimeDeduction > 0) {
    reasonParts.push(
      `娱乐超时 ${entertainmentOvertimeMinutes} 分钟，扣 ${overtimeDeduction} 分`,
    );
  } else if (entertainmentOvertimeMinutes > 0) {
    reasonParts.push(`娱乐超时 ${entertainmentOvertimeMinutes} 分钟，未达扣分阈值`);
  } else {
    reasonParts.push('娱乐无超时');
  }

  return { delta, reason: reasonParts.join('；') };
}