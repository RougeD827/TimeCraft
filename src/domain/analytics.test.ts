import { describe, expect, it } from 'vitest';
import type { ActivityCategory, BehaviorLog, PlanBlock, WeeklyQuota } from './types';
import { calculatePeriodSummary, mergePlannedMinutesByCategory } from './analytics';

/** 构造活动分类的测试辅助函数 */
function makeCategory(
  overrides: Partial<ActivityCategory> & Pick<ActivityCategory, 'id' | 'group'>,
): ActivityCategory {
  return {
    familyId: 'fam_01',
    name: '测试分类',
    color: '#ff0000',
    icon: 'book',
    nfcCode: null,
    isArchived: false,
    sortOrder: 0,
    ...overrides,
  };
}

/** 构造规划块的测试辅助函数 */
function makePlanBlock(
  overrides: Partial<PlanBlock> & Pick<PlanBlock, 'id' | 'categoryId' | 'plannedMinutes'>,
): PlanBlock {
  return {
    childId: 'child_01',
    date: '2026-12-26',
    title: '测试规划',
    startMinute: 0,
    endMinute: overrides.plannedMinutes,
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:00.000Z',
    ...overrides,
  };
}

/** 构造已结束行为记录的测试辅助函数 */
function makeLog(
  overrides: Partial<BehaviorLog> & Pick<BehaviorLog, 'id' | 'categoryId' | 'durationMinutes'>,
): BehaviorLog {
  return {
    childId: 'child_01',
    date: '2026-12-26',
    startTime: '2026-12-26T02:00:00.000Z',
    endTime: '2026-12-26T02:30:00.000Z',
    source: 'nfc',
    isEdited: false,
    ...overrides,
  };
}

describe('calculatePeriodSummary 周期对照分析', () => {
  it('场景1：空数据返回 0 达成率且 byGroup 仍包含 4 大类', () => {
    const summary = calculatePeriodSummary([], [], []);
    expect(summary.totalPlannedMinutes).toBe(0);
    expect(summary.totalActualMinutes).toBe(0);
    expect(summary.complianceRate).toBe(0);
    expect(summary.byCategory).toEqual([]);
    expect(summary.byGroup).toHaveLength(4);
    expect(summary.byGroup.map((item) => item.group)).toEqual([
      'learning',
      'health',
      'entertainment',
      'buffer',
    ]);
    expect(summary.entertainmentOvertimeMinutes).toBe(0);
  });

  it('场景2：完全按计划达成时达成率为 100 且所有偏差为 0', () => {
    const categories = [
      makeCategory({ id: 'cat_study', group: 'learning', name: '写作业' }),
      makeCategory({ id: 'cat_sport', group: 'health', name: '运动' }),
    ];
    const planBlocks = [
      makePlanBlock({ id: 'p1', categoryId: 'cat_study', plannedMinutes: 60 }),
      makePlanBlock({ id: 'p2', categoryId: 'cat_sport', plannedMinutes: 30 }),
    ];
    const behaviorLogs = [
      makeLog({ id: 'l1', categoryId: 'cat_study', durationMinutes: 60 }),
      makeLog({ id: 'l2', categoryId: 'cat_sport', durationMinutes: 30 }),
    ];
    const summary = calculatePeriodSummary(categories, planBlocks, behaviorLogs);
    expect(summary.totalPlannedMinutes).toBe(90);
    expect(summary.totalActualMinutes).toBe(90);
    expect(summary.complianceRate).toBe(100);
    expect(summary.entertainmentOvertimeMinutes).toBe(0);
    for (const item of summary.byCategory) {
      expect(item.deviationMinutes).toBe(0);
    }
  });

  it('场景3：防串类抵消校验，游戏超时不能抵消作业欠账', () => {
    const categories = [
      makeCategory({ id: 'cat_study', group: 'learning', name: '写作业' }),
      makeCategory({ id: 'cat_game', group: 'entertainment', name: '玩游戏' }),
    ];
    const planBlocks = [
      makePlanBlock({ id: 'p1', categoryId: 'cat_study', plannedMinutes: 60 }),
      makePlanBlock({ id: 'p2', categoryId: 'cat_game', plannedMinutes: 30 }),
    ];
    const behaviorLogs = [
      makeLog({ id: 'l1', categoryId: 'cat_study', durationMinutes: 30 }),
      makeLog({ id: 'l2', categoryId: 'cat_game', durationMinutes: 90 }),
    ];
    const summary = calculatePeriodSummary(categories, planBlocks, behaviorLogs);
    // 有效达成 = min(60,30) + min(30,90) = 30 + 30 = 60，达成率 = round(60/90*100) = 67
    expect(summary.totalPlannedMinutes).toBe(90);
    expect(summary.totalActualMinutes).toBe(120);
    expect(summary.complianceRate).toBe(67);
    expect(summary.entertainmentOvertimeMinutes).toBe(60);
  });

  it('场景4：进行中记录（endTime: null）不计入实际时长', () => {
    const categories = [makeCategory({ id: 'cat_study', group: 'learning' })];
    const planBlocks = [
      makePlanBlock({ id: 'p1', categoryId: 'cat_study', plannedMinutes: 60 }),
    ];
    const behaviorLogs = [
      makeLog({ id: 'l1', categoryId: 'cat_study', durationMinutes: 0, endTime: null }),
    ];
    const summary = calculatePeriodSummary(categories, planBlocks, behaviorLogs);
    expect(summary.totalActualMinutes).toBe(0);
    expect(summary.byCategory).toHaveLength(1);
    expect(summary.byCategory[0]?.actualMinutes).toBe(0);
    expect(summary.byCategory[0]?.deviationMinutes).toBe(-60);
    expect(summary.complianceRate).toBe(0);
  });

  it('场景5：已归档分类的历史记录仍能正常统计不崩溃', () => {
    const categories = [
      makeCategory({
        id: 'cat_old',
        group: 'entertainment',
        name: '旧活动',
        isArchived: true,
      }),
    ];
    const planBlocks = [
      makePlanBlock({ id: 'p1', categoryId: 'cat_old', plannedMinutes: 20 }),
    ];
    const behaviorLogs = [
      makeLog({ id: 'l1', categoryId: 'cat_old', durationMinutes: 25 }),
    ];
    const summary = calculatePeriodSummary(categories, planBlocks, behaviorLogs);
    expect(summary.totalPlannedMinutes).toBe(20);
    expect(summary.totalActualMinutes).toBe(25);
    expect(summary.complianceRate).toBe(100);
    expect(summary.entertainmentOvertimeMinutes).toBe(5);
    expect(summary.byCategory[0]?.categoryName).toBe('旧活动');
  });

  it('场景6：占比百分比与 byGroup 汇总精确校验', () => {
    const categories = [
      makeCategory({ id: 'cat_study', group: 'learning', name: '写作业' }),
      makeCategory({ id: 'cat_game', group: 'entertainment', name: '玩游戏' }),
    ];
    const planBlocks = [
      makePlanBlock({ id: 'p1', categoryId: 'cat_study', plannedMinutes: 60 }),
      makePlanBlock({ id: 'p2', categoryId: 'cat_game', plannedMinutes: 30 }),
    ];
    const behaviorLogs = [
      makeLog({ id: 'l1', categoryId: 'cat_study', durationMinutes: 30 }),
      makeLog({ id: 'l2', categoryId: 'cat_game', durationMinutes: 60 }),
    ];
    const summary = calculatePeriodSummary(categories, planBlocks, behaviorLogs);

    // 排序：规划降序（写作业 60 > 玩游戏 30）
    expect(summary.byCategory.map((item) => item.categoryId)).toEqual([
      'cat_study',
      'cat_game',
    ]);
    expect(summary.byCategory[0]?.plannedSharePercent).toBe(67); // round(60/90*100)
    expect(summary.byCategory[1]?.plannedSharePercent).toBe(33); // round(30/90*100)
    expect(summary.byCategory[0]?.actualSharePercent).toBe(33); // round(30/90*100)
    expect(summary.byCategory[1]?.actualSharePercent).toBe(67); // round(60/90*100)

    const learning = summary.byGroup.find((item) => item.group === 'learning');
    const entertainment = summary.byGroup.find(
      (item) => item.group === 'entertainment',
    );
    expect(learning).toEqual({
      group: 'learning',
      plannedMinutes: 60,
      actualMinutes: 30,
      deviationMinutes: -30,
      plannedSharePercent: 67,
      actualSharePercent: 33,
    });
    expect(entertainment).toEqual({
      group: 'entertainment',
      plannedMinutes: 30,
      actualMinutes: 60,
      deviationMinutes: 30,
      plannedSharePercent: 33,
      actualSharePercent: 67,
    });
  });

  it('场景7：周配额与每日计划块混用时按分类去重，绝不重复叠加', () => {
    const categories = [
      makeCategory({ id: 'cat_study', group: 'learning', name: '作业学习' }),
      makeCategory({ id: 'cat_read', group: 'learning', name: '课外阅读' }),
      makeCategory({ id: 'cat_game', group: 'entertainment', name: '电子游戏' }),
    ];
    // 作业：仅排了每日计划块（60 + 60 = 120）；阅读：既有周配额 180，又排了日计划 60（应按 180 算）；游戏：仅周配额 120
    const planBlocks = [
      makePlanBlock({ id: 'p1', categoryId: 'cat_study', plannedMinutes: 60 }),
      makePlanBlock({ id: 'p2', categoryId: 'cat_study', plannedMinutes: 60 }),
      makePlanBlock({ id: 'p3', categoryId: 'cat_read', plannedMinutes: 60 }),
    ];
    const weeklyQuotas: WeeklyQuota[] = [
      {
        id: 'q1',
        childId: 'child_01',
        weekStartDate: '2027-01-04',
        categoryId: 'cat_read',
        targetMinutes: 180,
        updatedAt: '2027-01-04T00:00:00.000Z',
      },
      {
        id: 'q2',
        childId: 'child_01',
        weekStartDate: '2027-01-04',
        categoryId: 'cat_game',
        targetMinutes: 120,
        updatedAt: '2027-01-04T00:00:00.000Z',
      },
    ];
    const behaviorLogs = [
      makeLog({ id: 'l1', categoryId: 'cat_study', durationMinutes: 120 }),
      makeLog({ id: 'l2', categoryId: 'cat_read', durationMinutes: 120 }),
      makeLog({ id: 'l3', categoryId: 'cat_game', durationMinutes: 150 }),
    ];

    const merged = mergePlannedMinutesByCategory(planBlocks, weeklyQuotas);
    expect(merged.get('cat_study')).toBe(120);
    expect(merged.get('cat_read')).toBe(180); // 绝不是 180 + 60 = 240
    expect(merged.get('cat_game')).toBe(120);

    const summary = calculatePeriodSummary(categories, planBlocks, behaviorLogs, weeklyQuotas);
    // 总规划 = 120 + 180 + 120 = 420
    expect(summary.totalPlannedMinutes).toBe(420);
    expect(summary.totalActualMinutes).toBe(390);
    // 有效达成 = min(120,120) + min(180,120) + min(120,150) = 120 + 120 + 120 = 360 -> 86%
    expect(summary.complianceRate).toBe(86);
    // 电子游戏超额 = 150 - 120 = 30
    expect(summary.entertainmentOvertimeMinutes).toBe(30);
  });
});