import { describe, expect, it } from 'vitest';
import {
  createDefaultCategories,
  createDefaultFixedSchedules,
  createDefaultProfile,
} from './defaults';

describe('M0 默认种子数据契约校验', () => {
  it('默认孩子档案应包含多家庭扩展字段', () => {
    const profile = createDefaultProfile('2026-12-26T00:00:00.000Z');
    expect(profile.id).toBeTruthy();
    expect(profile.familyId).toBeTruthy();
    expect(profile.gradeLabel).toBe('小学四年级');
  });

  it('默认活动分类应覆盖 4 个大类且 NFC 短码不重复', () => {
    const categories = createDefaultCategories();
    const groups = new Set(categories.map((c) => c.group));
    expect(groups.has('learning')).toBe(true);
    expect(groups.has('health')).toBe(true);
    expect(groups.has('entertainment')).toBe(true);
    expect(groups.has('buffer')).toBe(true);

    const nfcCodes = categories
      .map((c) => c.nfcCode)
      .filter((code): code is string => code !== null);
    expect(new Set(nfcCodes).size).toBe(nfcCodes.length);
  });

  it('默认硬性时间模板起止分钟数全部合法', () => {
    const schedules = createDefaultFixedSchedules();
    expect(schedules.length).toBeGreaterThan(0);
    for (const item of schedules) {
      expect(item.startMinute).toBeGreaterThanOrEqual(0);
      expect(item.endMinute).toBeLessThanOrEqual(1440);
      expect(item.endMinute).toBeGreaterThan(item.startMinute);
      expect(item.weekdays.length).toBeGreaterThan(0);
    }
  });
});
