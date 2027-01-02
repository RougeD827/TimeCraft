import { describe, expect, it } from 'vitest';
import type { FixedSchedule, TimeInterval, Weekday } from './types';
import {
  calculateDailyTimePool,
  calculateWeeklyTimePool,
  formatMinuteOfDay,
  mergeTimeIntervals,
} from './timePool';

/** 构造硬性时间模板的测试辅助函数 */
function makeSchedule(
  overrides: Partial<FixedSchedule> & Pick<FixedSchedule, 'id' | 'weekdays' | 'startMinute' | 'endMinute'>,
): FixedSchedule {
  return {
    childId: 'child_01',
    title: '测试模板',
    isActive: true,
    ...overrides,
  };
}

describe('mergeTimeIntervals 区间合并', () => {
  it('空数组返回空数组', () => {
    expect(mergeTimeIntervals([])).toEqual([]);
  });

  it('合并重叠区间 [0,420] 与 [400,480] 得到 [0,480]', () => {
    const intervals: TimeInterval[] = [
      { startMinute: 0, endMinute: 420 },
      { startMinute: 400, endMinute: 480 },
    ];
    expect(mergeTimeIntervals(intervals)).toEqual([{ startMinute: 0, endMinute: 480 }]);
  });

  it('合并首尾相邻区间 [480,720] 与 [720,900] 得到 [480,900]', () => {
    const intervals: TimeInterval[] = [
      { startMinute: 480, endMinute: 720 },
      { startMinute: 720, endMinute: 900 },
    ];
    expect(mergeTimeIntervals(intervals)).toEqual([{ startMinute: 480, endMinute: 900 }]);
  });

  it('乱序输入也能正确排序后合并', () => {
    const intervals: TimeInterval[] = [
      { startMinute: 900, endMinute: 1000 },
      { startMinute: 0, endMinute: 100 },
      { startMinute: 80, endMinute: 950 },
    ];
    expect(mergeTimeIntervals(intervals)).toEqual([
      { startMinute: 0, endMinute: 1000 },
    ]);
  });

  it('过滤 endMinute <= startMinute 的无效区间', () => {
    const intervals: TimeInterval[] = [
      { startMinute: 100, endMinute: 50 },
      { startMinute: 200, endMinute: 200 },
      { startMinute: 300, endMinute: 400 },
    ];
    expect(mergeTimeIntervals(intervals)).toEqual([{ startMinute: 300, endMinute: 400 }]);
  });

  it('越界值裁剪到 [0, 1440]', () => {
    const intervals: TimeInterval[] = [
      { startMinute: -100, endMinute: 50 },
      { startMinute: 1400, endMinute: 1600 },
    ];
    expect(mergeTimeIntervals(intervals)).toEqual([
      { startMinute: 0, endMinute: 50 },
      { startMinute: 1400, endMinute: 1440 },
    ]);
  });
});

describe('calculateDailyTimePool 每日可控时间池', () => {
  it('场景1：无硬性时间时空数组，全天均为可控时间', () => {
    const result = calculateDailyTimePool([], 1);
    expect(result.weekday).toBe(1);
    expect(result.fixedSlots).toEqual([]);
    expect(result.totalFixedMinutes).toBe(0);
    expect(result.controllableSlots).toEqual([{ startMinute: 0, endMinute: 1440 }]);
    expect(result.totalControllableMinutes).toBe(1440);
    expect(result.totalFixedMinutes + result.totalControllableMinutes).toBe(1440);
  });

  it('场景2：典型工作日（睡眠+上课+晚餐）精确分段且总和为 1440', () => {
    const weekday: Weekday = 3;
    const schedules: FixedSchedule[] = [
      makeSchedule({ id: 'sleep_morning', weekdays: [1, 2, 3, 4, 5], startMinute: 0, endMinute: 420 }),
      makeSchedule({ id: 'sleep_night', weekdays: [1, 2, 3, 4, 5], startMinute: 1320, endMinute: 1440 }),
      makeSchedule({ id: 'school', weekdays: [1, 2, 3, 4, 5], startMinute: 480, endMinute: 1020 }),
      makeSchedule({ id: 'dinner', weekdays: [1, 2, 3, 4, 5], startMinute: 1080, endMinute: 1140 }),
    ];
    const result = calculateDailyTimePool(schedules, weekday);
    expect(result.fixedSlots).toEqual([
      { startMinute: 0, endMinute: 420 },
      { startMinute: 480, endMinute: 1020 },
      { startMinute: 1080, endMinute: 1140 },
      { startMinute: 1320, endMinute: 1440 },
    ]);
    expect(result.controllableSlots).toEqual([
      { startMinute: 420, endMinute: 480 },
      { startMinute: 1020, endMinute: 1080 },
      { startMinute: 1140, endMinute: 1320 },
    ]);
    expect(result.totalFixedMinutes).toBe(1140);
    expect(result.totalControllableMinutes).toBe(300);
    expect(result.totalFixedMinutes + result.totalControllableMinutes).toBe(1440);
  });

  it('场景3：停用项与非当日星期模板不参与计算', () => {
    const weekday: Weekday = 6;
    const schedules: FixedSchedule[] = [
      makeSchedule({ id: 'inactive', weekdays: [6], startMinute: 0, endMinute: 300, isActive: false }),
      makeSchedule({ id: 'monday', weekdays: [1], startMinute: 480, endMinute: 600 }),
      makeSchedule({ id: 'saturday', weekdays: [6], startMinute: 600, endMinute: 720 }),
    ];
    const result = calculateDailyTimePool(schedules, weekday);
    expect(result.fixedSlots).toEqual([{ startMinute: 600, endMinute: 720 }]);
    expect(result.totalFixedMinutes).toBe(120);
    expect(result.totalControllableMinutes).toBe(1320);
    expect(result.totalFixedMinutes + result.totalControllableMinutes).toBe(1440);
  });

  it('场景4：乱序重叠与相邻区间合并后不重复扣减', () => {
    const weekday: Weekday = 2;
    const schedules: FixedSchedule[] = [
      makeSchedule({ id: 'a', weekdays: [weekday], startMinute: 400, endMinute: 480 }),
      makeSchedule({ id: 'b', weekdays: [weekday], startMinute: 0, endMinute: 420 }),
      makeSchedule({ id: 'c', weekdays: [weekday], startMinute: 720, endMinute: 900 }),
      makeSchedule({ id: 'd', weekdays: [weekday], startMinute: 480, endMinute: 720 }),
    ];
    const result = calculateDailyTimePool(schedules, weekday);
    expect(result.fixedSlots).toEqual([{ startMinute: 0, endMinute: 900 }]);
    expect(result.totalFixedMinutes).toBe(900);
    expect(result.controllableSlots).toEqual([{ startMinute: 900, endMinute: 1440 }]);
    expect(result.totalControllableMinutes).toBe(540);
    expect(result.totalFixedMinutes + result.totalControllableMinutes).toBe(1440);
  });

  it('场景5：硬性时间覆盖全天时可控时间为 0', () => {
    const schedules: FixedSchedule[] = [
      makeSchedule({ id: 'full', weekdays: [1, 2, 3, 4, 5, 6, 7], startMinute: 0, endMinute: 1440 }),
    ];
    const result = calculateDailyTimePool(schedules, 5);
    expect(result.totalControllableMinutes).toBe(0);
    expect(result.controllableSlots).toEqual([]);
    expect(result.totalFixedMinutes).toBe(1440);
    expect(result.totalFixedMinutes + result.totalControllableMinutes).toBe(1440);
  });

  it('场景6：非法时段与越界值不崩溃且裁剪正确', () => {
    const weekday: Weekday = 7;
    const schedules: FixedSchedule[] = [
      makeSchedule({ id: 'reversed', weekdays: [weekday], startMinute: 500, endMinute: 300 }),
      makeSchedule({ id: 'oob', weekdays: [weekday], startMinute: -60, endMinute: 1500 }),
      makeSchedule({ id: 'valid', weekdays: [weekday], startMinute: 200, endMinute: 240 }),
    ];
    const result = calculateDailyTimePool(schedules, weekday);
    expect(result.fixedSlots).toEqual([{ startMinute: 0, endMinute: 1440 }]);
    expect(result.totalFixedMinutes).toBe(1440);
    expect(result.totalControllableMinutes).toBe(0);
    expect(result.controllableSlots).toEqual([]);
  });
});

describe('formatMinuteOfDay 分钟格式化', () => {
  it('场景7：0 -> "00:00"，450 -> "07:30"，1440 -> "24:00"', () => {
    expect(formatMinuteOfDay(0)).toBe('00:00');
    expect(formatMinuteOfDay(450)).toBe('07:30');
    expect(formatMinuteOfDay(1440)).toBe('24:00');
  });

  it('其他典型分钟数格式化正确', () => {
    expect(formatMinuteOfDay(60)).toBe('01:00');
    expect(formatMinuteOfDay(720)).toBe('12:00');
    expect(formatMinuteOfDay(1325)).toBe('22:05');
  });
});

describe('calculateWeeklyTimePool 整周可控时间池汇总', () => {
  it('正确汇总周一至周日总硬性时长与总可控时长（总和恒等于 7 * 1440）', () => {
    const schedules: FixedSchedule[] = [
      // 每天睡眠 10 小时 = 600 分钟
      makeSchedule({ id: 'sleep_am', weekdays: [1, 2, 3, 4, 5, 6, 7], startMinute: 0, endMinute: 420 }),
      makeSchedule({ id: 'sleep_pm', weekdays: [1, 2, 3, 4, 5, 6, 7], startMinute: 1260, endMinute: 1440 }),
      // 工作日上学 8 小时 = 480 分钟
      makeSchedule({ id: 'school', weekdays: [1, 2, 3, 4, 5], startMinute: 480, endMinute: 960 }),
    ];
    const weekly = calculateWeeklyTimePool(schedules);
    // 固定时长：7 * 600 + 5 * 480 = 4200 + 2400 = 6600
    expect(weekly.totalFixedMinutes).toBe(6600);
    // 可控时长：7 * 1440 - 6600 = 10080 - 6600 = 3480
    expect(weekly.totalControllableMinutes).toBe(3480);
    expect(weekly.totalFixedMinutes + weekly.totalControllableMinutes).toBe(7 * 1440);
    expect(weekly.byWeekday[1].totalControllableMinutes).toBe(360);
    expect(weekly.byWeekday[6].totalControllableMinutes).toBe(840);
  });
});
