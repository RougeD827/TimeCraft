import type {
  ActivityCategory,
  BehaviorLog,
  CategoryGroup,
  PlanBlock,
  WeeklyQuota,
} from './types';

/** 单个分类的规划与实际对照项 */
export interface CategoryComparisonItem {
  categoryId: string;
  categoryName: string;
  group: CategoryGroup;
  color: string;
  plannedMinutes: number;
  actualMinutes: number;
  /** 偏差 = actualMinutes - plannedMinutes（正数表示超出规划，负数表示未达规划） */
  deviationMinutes: number;
  /** 该分类占总规划时长的百分比（0~100，保留整数；总规划为 0 时为 0） */
  plannedSharePercent: number;
  /** 该分类占总实际时长的百分比（0~100，保留整数；总实际为 0 时为 0） */
  actualSharePercent: number;
}

/** 单个大类的规划与实际对照项 */
export interface GroupComparisonItem {
  group: CategoryGroup;
  plannedMinutes: number;
  actualMinutes: number;
  deviationMinutes: number;
  plannedSharePercent: number;
  actualSharePercent: number;
}

/** 周期对照汇总报告 */
export interface PeriodSummary {
  totalPlannedMinutes: number;
  totalActualMinutes: number;
  /**
   * 计划达成率（0~100 整数）：
   * - 若 totalPlannedMinutes === 0，返回 0；
   * - 对每个有规划的分类，有效达成时长 = Math.min(plannedMinutes, actualMinutes)；
   * - complianceRate = Math.round((所有分类有效达成时长之和 / totalPlannedMinutes) * 100)
   */
  complianceRate: number;
  byCategory: CategoryComparisonItem[];
  byGroup: GroupComparisonItem[];
  /** 娱乐类（group === 'entertainment'）超出规划的总分钟数（>= 0） */
  entertainmentOvertimeMinutes: number;
}

/** 固定四个大类顺序 */
const FIXED_GROUPS: CategoryGroup[] = ['learning', 'health', 'entertainment', 'buffer'];

/** 计算百分比（分母为 0 时返回 0，结果四舍五入取整） */
function percentOf(part: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.round((part / total) * 100);
}

/**
 * 合并周期内的每日计划块与周总量配额（防重复计算黄金口径）：
 * - 对同一分类：若设定了有效周配额（targetMinutes > 0），以周配额作为本周期有效计划总量；
 * - 若未设定周配额，则按该分类下所有每日计划块时长求和。
 */
export function mergePlannedMinutesByCategory(
  planBlocks: PlanBlock[],
  weeklyQuotas: WeeklyQuota[] = [],
): Map<string, number> {
  const dailySumByCategory = new Map<string, number>();
  for (const block of planBlocks) {
    if (block.plannedMinutes <= 0) continue;
    dailySumByCategory.set(
      block.categoryId,
      (dailySumByCategory.get(block.categoryId) ?? 0) + block.plannedMinutes,
    );
  }

  const quotaByCategory = new Map<string, number>();
  for (const quota of weeklyQuotas) {
    if (quota.targetMinutes > 0) {
      quotaByCategory.set(quota.categoryId, quota.targetMinutes);
    }
  }

  const merged = new Map<string, number>(dailySumByCategory);
  for (const [categoryId, targetMinutes] of quotaByCategory) {
    merged.set(categoryId, targetMinutes);
  }
  return merged;
}

/**
 * 汇总指定周期内的规划与实际行为对照报告
 * 注意：仅统计已结束的 behaviorLogs（endTime !== null 且 durationMinutes > 0）
 * 当传入 weeklyQuotas（周视图/周复盘）时，自动按防重复口径合并周配额与每日计划块。
 */
export function calculatePeriodSummary(
  categories: ActivityCategory[],
  planBlocks: PlanBlock[],
  behaviorLogs: BehaviorLog[],
  weeklyQuotas: WeeklyQuota[] = [],
): PeriodSummary {
  // 第一步：分类索引（含已归档分类，保证历史记录可正常统计）
  const categoryMap = new Map<string, ActivityCategory>();
  for (const category of categories) {
    categoryMap.set(category.id, category);
  }

  // 第二步：汇总规划分钟数（按 categoryId，周配额与日计划防重复合并）
  const plannedByCategory = mergePlannedMinutesByCategory(planBlocks, weeklyQuotas);

  // 第三步：汇总实际分钟数（仅已结束且时长大于 0 的记录）
  const actualByCategory = new Map<string, number>();
  for (const log of behaviorLogs) {
    if (log.endTime === null || log.durationMinutes <= 0) {
      continue;
    }
    actualByCategory.set(
      log.categoryId,
      (actualByCategory.get(log.categoryId) ?? 0) + log.durationMinutes,
    );
  }

  // 第四步：收集所有出现过的 categoryId（规划 > 0 或实际 > 0）
  const involvedCategoryIds = new Set<string>();
  for (const [categoryId, minutes] of plannedByCategory) {
    if (minutes > 0) {
      involvedCategoryIds.add(categoryId);
    }
  }
  for (const [categoryId, minutes] of actualByCategory) {
    if (minutes > 0) {
      involvedCategoryIds.add(categoryId);
    }
  }

  const totalPlannedMinutes = [...plannedByCategory.values()].reduce(
    (sum, minutes) => sum + minutes,
    0,
  );
  const totalActualMinutes = [...actualByCategory.values()].reduce(
    (sum, minutes) => sum + minutes,
    0,
  );

  // 第五步：逐分类计算对照项、有效达成时长与娱乐超时分钟数
  const byCategory: CategoryComparisonItem[] = [];
  let effectiveAchievedMinutes = 0;
  let entertainmentOvertimeMinutes = 0;

  for (const categoryId of involvedCategoryIds) {
    const planned = plannedByCategory.get(categoryId) ?? 0;
    const actual = actualByCategory.get(categoryId) ?? 0;
    const category = categoryMap.get(categoryId);
    const deviation = actual - planned;

    if (planned > 0) {
      effectiveAchievedMinutes += Math.min(planned, actual);
    }
    if (category?.group === 'entertainment' && deviation > 0) {
      entertainmentOvertimeMinutes += deviation;
    }

    byCategory.push({
      categoryId,
      categoryName: category?.name ?? categoryId,
      group: category?.group ?? 'buffer',
      color: category?.color ?? '#94a3b8',
      plannedMinutes: planned,
      actualMinutes: actual,
      deviationMinutes: deviation,
      plannedSharePercent: percentOf(planned, totalPlannedMinutes),
      actualSharePercent: percentOf(actual, totalActualMinutes),
    });
  }

  // 第六步：按 plannedMinutes 降序（相同时按 actualMinutes 降序）排列
  byCategory.sort((a, b) => {
    if (b.plannedMinutes !== a.plannedMinutes) {
      return b.plannedMinutes - a.plannedMinutes;
    }
    return b.actualMinutes - a.actualMinutes;
  });

  // 第七步：按大类汇总（始终输出固定 4 个大类）
  const groupPlanned = new Map<CategoryGroup, number>();
  const groupActual = new Map<CategoryGroup, number>();
  for (const group of FIXED_GROUPS) {
    groupPlanned.set(group, 0);
    groupActual.set(group, 0);
  }
  for (const item of byCategory) {
    groupPlanned.set(item.group, (groupPlanned.get(item.group) ?? 0) + item.plannedMinutes);
    groupActual.set(item.group, (groupActual.get(item.group) ?? 0) + item.actualMinutes);
  }

  const byGroup: GroupComparisonItem[] = FIXED_GROUPS.map((group) => {
    const planned = groupPlanned.get(group) ?? 0;
    const actual = groupActual.get(group) ?? 0;
    return {
      group,
      plannedMinutes: planned,
      actualMinutes: actual,
      deviationMinutes: actual - planned,
      plannedSharePercent: percentOf(planned, totalPlannedMinutes),
      actualSharePercent: percentOf(actual, totalActualMinutes),
    };
  });

  // 第八步：计算总体计划达成率
  const complianceRate =
    totalPlannedMinutes === 0
      ? 0
      : Math.round((effectiveAchievedMinutes / totalPlannedMinutes) * 100);

  return {
    totalPlannedMinutes,
    totalActualMinutes,
    complianceRate,
    byCategory,
    byGroup,
    entertainmentOvertimeMinutes,
  };
}