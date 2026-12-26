import { describe, expect, it } from 'vitest';
import type { PointLedgerEntry } from './types';
import {
  calculatePointSummary,
  hasSettledPeriod,
  suggestPeriodPoints,
} from './points';

/** 构造积分流水的测试辅助函数 */
function makeEntry(
  overrides: Partial<PointLedgerEntry> & Pick<PointLedgerEntry, 'id' | 'delta' | 'type'>,
): PointLedgerEntry {
  return {
    childId: 'child_01',
    date: '2026-12-26',
    reason: '测试流水',
    createdAt: '2026-12-26T00:00:00.000Z',
    ...overrides,
  };
}

describe('calculatePointSummary 积分汇总', () => {
  it('场景1：空账本余额、收入、扣减均为 0', () => {
    expect(calculatePointSummary([])).toEqual({
      totalBalance: 0,
      totalEarned: 0,
      totalDeducted: 0,
    });
  });

  it('场景2：混合正负流水（奖励、扣分、手动调整、兑换）准确汇总', () => {
    const entries = [
      makeEntry({ id: 'e1', delta: 10, type: 'plan_reward', reason: '完成作业计划' }),
      makeEntry({ id: 'e2', delta: -3, type: 'overtime_penalty', reason: '娱乐超时' }),
      makeEntry({ id: 'e3', delta: 5, type: 'manual_adjust', reason: '家长奖励' }),
      makeEntry({ id: 'e4', delta: -8, type: 'redeem', reason: '兑换玩具' }),
    ];
    expect(calculatePointSummary(entries)).toEqual({
      totalBalance: 4,
      totalEarned: 15,
      totalDeducted: 11,
    });
  });
});

describe('hasSettledPeriod 防重复结算校验', () => {
  const entries = [
    makeEntry({
      id: 'e1',
      delta: 10,
      type: 'plan_reward',
      relatedPeriod: '2026-12-28',
    }),
    makeEntry({
      id: 'e2',
      delta: -2,
      type: 'overtime_penalty',
      relatedPeriod: '2026-12-28',
    }),
    makeEntry({
      id: 'e3',
      delta: 10,
      type: 'plan_reward',
      relatedPeriod: '2026-W52',
    }),
  ];

  it('场景3：不带 type 时任意同周期流水均判定已结算', () => {
    expect(hasSettledPeriod(entries, '2026-12-28')).toBe(true);
    expect(hasSettledPeriod(entries, '2026-W52')).toBe(true);
    expect(hasSettledPeriod(entries, '2027-01-01')).toBe(false);
  });

  it('场景3：带 type 时仅匹配同类型的流水', () => {
    expect(hasSettledPeriod(entries, '2026-12-28', 'plan_reward')).toBe(true);
    expect(hasSettledPeriod(entries, '2026-12-28', 'overtime_penalty')).toBe(true);
    // 2026-W52 只有 plan_reward，查扣分类别应为 false
    expect(hasSettledPeriod(entries, '2026-W52', 'overtime_penalty')).toBe(false);
    // 空账本恒为 false
    expect(hasSettledPeriod([], '2026-12-28')).toBe(false);
  });
});

describe('suggestPeriodPoints 参考积分建议', () => {
  it('场景4：覆盖 4 档达成率基础分（无娱乐超时）', () => {
    expect(suggestPeriodPoints(95, 0).delta).toBe(10);
    expect(suggestPeriodPoints(90, 0).delta).toBe(10);
    expect(suggestPeriodPoints(80, 0).delta).toBe(5);
    expect(suggestPeriodPoints(75, 0).delta).toBe(5);
    expect(suggestPeriodPoints(65, 0).delta).toBe(2);
    expect(suggestPeriodPoints(60, 0).delta).toBe(2);
    expect(suggestPeriodPoints(59, 0).delta).toBe(0);
  });

  it('场景5：娱乐超时扣分边界（29 分钟不扣、30 分钟扣 2、65 分钟扣 4）', () => {
    expect(suggestPeriodPoints(100, 29).delta).toBe(10);
    expect(suggestPeriodPoints(100, 30).delta).toBe(8);
    expect(suggestPeriodPoints(100, 65).delta).toBe(6);
    // 与低达成率叠加
    expect(suggestPeriodPoints(50, 30).delta).toBe(-2);
  });

  it('场景6：建议结果附带可读的中文说明', () => {
    const result = suggestPeriodPoints(92, 60);
    expect(result.delta).toBe(6);
    expect(result.reason).toContain('92%');
    expect(result.reason).toContain('娱乐超时 60 分钟');
  });
});