import { describe, expect, it } from 'vitest';
import type { ActivityCategory, BehaviorLog } from './types';
import {
  calcDurationMinutes,
  formatLocalDate,
  isActiveLogOverdue,
  processNfcTap,
} from './nfcStateMachine';

/** 构造活动分类的测试辅助函数 */
function makeCategory(
  overrides: Partial<ActivityCategory> & Pick<ActivityCategory, 'id' | 'nfcCode'>,
): ActivityCategory {
  return {
    familyId: 'fam_01',
    name: '测试分类',
    group: 'learning',
    color: '#ff0000',
    icon: 'book',
    isArchived: false,
    sortOrder: 0,
    ...overrides,
  };
}

/** 构造进行中行为记录的测试辅助函数 */
function makeActiveLog(
  overrides: Partial<BehaviorLog> & Pick<BehaviorLog, 'id' | 'categoryId' | 'startTime'>,
): BehaviorLog {
  return {
    childId: 'child_01',
    date: '2026-12-26',
    endTime: null,
    durationMinutes: 0,
    source: 'nfc',
    isEdited: false,
    ...overrides,
  };
}

/** 固定 ID 生成器：按调用顺序返回递增 ID */
function makeIdFactory(prefix: string): () => string {
  let counter = 0;
  return () => `${prefix}_${++counter}`;
}

describe('formatLocalDate 本地日期格式化', () => {
  it('正确输出 YYYY-MM-DD 格式', () => {
    expect(formatLocalDate(new Date(2026, 11, 26, 15, 30))).toBe('2026-12-26');
    expect(formatLocalDate(new Date(2026, 0, 5, 8, 0))).toBe('2026-01-05');
  });
});

describe('processNfcTap 状态机引擎', () => {
  const baseOptions = {
    childId: 'child_01',
    now: new Date(2026, 11, 26, 10, 0, 0),
    createId: makeIdFactory('log'),
  };

  it('场景1：未知 nfcCode 返回 unknown_tag 且不产生记录', () => {
    const categories = [makeCategory({ id: 'cat_study', nfcCode: 'study' })];
    const outcome = processNfcTap('unknown', categories, undefined, baseOptions);
    expect(outcome.action).toBe('unknown_tag');
    expect(outcome.startedLog).toBeUndefined();
    expect(outcome.stoppedLog).toBeUndefined();
  });

  it('场景1：已归档分类（isArchived: true）返回 unknown_tag', () => {
    const categories = [
      makeCategory({ id: 'cat_game', nfcCode: 'game', isArchived: true }),
    ];
    const outcome = processNfcTap('game', categories, undefined, baseOptions);
    expect(outcome.action).toBe('unknown_tag');
  });

  it('回归测试：空白 nfcCode 不应误匹配 nfcCode 为 null 的手动分类', () => {
    const categories = [makeCategory({ id: 'cat_manual', nfcCode: null })];
    const outcome = processNfcTap('   ', categories, undefined, baseOptions);
    expect(outcome.action).toBe('unknown_tag');
  });

  it('场景2：大小写与首尾空格容错匹配', () => {
    const categories = [makeCategory({ id: 'cat_game', nfcCode: 'game' })];
    const outcome = processNfcTap('  GAME  ', categories, undefined, baseOptions);
    expect(outcome.action).toBe('started');
    expect(outcome.startedLog?.categoryId).toBe('cat_game');
  });

  it('场景3：空闲时首次触发返回 started 并校验新记录字段', () => {
    const categories = [makeCategory({ id: 'cat_study', nfcCode: 'study' })];
    const outcome = processNfcTap('study', categories, undefined, baseOptions);
    expect(outcome.action).toBe('started');
    const started = outcome.startedLog;
    expect(started).toBeDefined();
    expect(started?.endTime).toBeNull();
    expect(started?.durationMinutes).toBe(0);
    expect(started?.source).toBe('nfc');
    expect(started?.isEdited).toBe(false);
    expect(started?.startTime).toBe(baseOptions.now.toISOString());
    expect(started?.date).toBe('2026-12-26');
    expect(started?.childId).toBe('child_01');
    expect(started?.categoryId).toBe('cat_study');
  });

  it('场景4：同一分类 5 秒后再次触发命中防抖返回 ignored_debounce', () => {
    const categories = [makeCategory({ id: 'cat_study', nfcCode: 'study' })];
    const startTime = new Date(2026, 11, 26, 10, 0, 0);
    const activeLog = makeActiveLog({
      id: 'log_1',
      categoryId: 'cat_study',
      startTime: startTime.toISOString(),
    });
    const outcome = processNfcTap(
      'study',
      categories,
      activeLog,
      { ...baseOptions, now: new Date(2026, 11, 26, 10, 0, 5) },
    );
    expect(outcome.action).toBe('ignored_debounce');
    expect(outcome.stoppedLog).toBeUndefined();
    expect(outcome.startedLog).toBeUndefined();
  });

  it('场景5：同一分类 45 分钟后再次触发返回 stopped 且原记录未被原地修改', () => {
    const categories = [makeCategory({ id: 'cat_study', nfcCode: 'study' })];
    const startTime = new Date(2026, 11, 26, 10, 0, 0);
    const activeLog = makeActiveLog({
      id: 'log_1',
      categoryId: 'cat_study',
      startTime: startTime.toISOString(),
    });
    const frozenSnapshot = JSON.parse(JSON.stringify(activeLog));
    const outcome = processNfcTap(
      'study',
      categories,
      activeLog,
      { ...baseOptions, now: new Date(2026, 11, 26, 10, 45, 0) },
    );
    expect(outcome.action).toBe('stopped');
    expect(outcome.stoppedLog?.durationMinutes).toBe(45);
    expect(outcome.stoppedLog?.endTime).toBe(
      new Date(2026, 11, 26, 10, 45, 0).toISOString(),
    );
    // 不可变性：入参 activeLog 未被修改
    expect(activeLog).toEqual(frozenSnapshot);
  });

  it('场景6：不同分类无缝切换返回 switched，同时结算旧记录并新建新记录', () => {
    const categories = [
      makeCategory({ id: 'cat_study', nfcCode: 'study' }),
      makeCategory({ id: 'cat_game', nfcCode: 'game' }),
    ];
    const startTime = new Date(2026, 11, 26, 10, 0, 0);
    const activeLog = makeActiveLog({
      id: 'log_1',
      categoryId: 'cat_study',
      startTime: startTime.toISOString(),
    });
    const now = new Date(2026, 11, 26, 10, 30, 0);
    const outcome = processNfcTap('game', categories, activeLog, {
      ...baseOptions,
      now,
    });
    expect(outcome.action).toBe('switched');
    expect(outcome.stoppedLog?.categoryId).toBe('cat_study');
    expect(outcome.stoppedLog?.durationMinutes).toBe(30);
    expect(outcome.stoppedLog?.endTime).toBe(now.toISOString());
    expect(outcome.startedLog?.categoryId).toBe('cat_game');
    expect(outcome.startedLog?.endTime).toBeNull();
    expect(outcome.startedLog?.durationMinutes).toBe(0);
    expect(outcome.startedLog?.startTime).toBe(now.toISOString());
  });
});

describe('calcDurationMinutes 持续分钟计算', () => {
  it('场景7：运行 20 秒结束时保底计 1 分钟', () => {
    const start = new Date(2026, 11, 26, 10, 0, 0);
    const end = new Date(2026, 11, 26, 10, 0, 20);
    expect(calcDurationMinutes(start.toISOString(), end)).toBe(1);
  });

  it('场景7：运行 0 秒或负差值时返回 0', () => {
    const start = new Date(2026, 11, 26, 10, 0, 0);
    expect(calcDurationMinutes(start.toISOString(), start)).toBe(0);
    const before = new Date(2026, 11, 26, 9, 59, 59);
    expect(calcDurationMinutes(start.toISOString(), before)).toBe(0);
  });

  it('整分钟与四舍五入计算正确', () => {
    const start = new Date(2026, 11, 26, 10, 0, 0);
    expect(
      calcDurationMinutes(start.toISOString(), new Date(2026, 11, 26, 10, 45, 0)),
    ).toBe(45);
    expect(
      calcDurationMinutes(start.toISOString(), new Date(2026, 11, 26, 10, 0, 89)),
    ).toBe(1);
  });
});

describe('isActiveLogOverdue 超时防呆检测', () => {
  const startTime = new Date(2026, 11, 26, 10, 0, 0);

  it('场景8：运行 239 分钟未超时返回 false', () => {
    const activeLog = makeActiveLog({
      id: 'log_1',
      categoryId: 'cat_study',
      startTime: startTime.toISOString(),
    });
    expect(
      isActiveLogOverdue(activeLog, new Date(2026, 11, 26, 13, 59, 0)),
    ).toBe(false);
  });

  it('场景8：运行 240 分钟及 241 分钟返回 true', () => {
    const activeLog = makeActiveLog({
      id: 'log_1',
      categoryId: 'cat_study',
      startTime: startTime.toISOString(),
    });
    expect(
      isActiveLogOverdue(activeLog, new Date(2026, 11, 26, 14, 0, 0)),
    ).toBe(true);
    expect(
      isActiveLogOverdue(activeLog, new Date(2026, 11, 26, 14, 1, 0)),
    ).toBe(true);
  });

  it('场景8：已结束记录或 undefined 返回 false', () => {
    const stoppedLog = makeActiveLog({
      id: 'log_1',
      categoryId: 'cat_study',
      startTime: startTime.toISOString(),
      endTime: new Date(2026, 11, 26, 11, 0, 0).toISOString(),
    });
    expect(isActiveLogOverdue(stoppedLog, new Date(2026, 11, 26, 20, 0, 0))).toBe(
      false,
    );
    expect(isActiveLogOverdue(undefined, new Date(2026, 11, 26, 20, 0, 0))).toBe(
      false,
    );
  });

  it('支持自定义阈值', () => {
    const activeLog = makeActiveLog({
      id: 'log_1',
      categoryId: 'cat_study',
      startTime: startTime.toISOString(),
    });
    expect(
      isActiveLogOverdue(activeLog, new Date(2026, 11, 26, 10, 31, 0), 30),
    ).toBe(true);
    expect(
      isActiveLogOverdue(activeLog, new Date(2026, 11, 26, 10, 29, 0), 30),
    ).toBe(false);
  });
});