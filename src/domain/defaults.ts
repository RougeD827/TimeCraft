import type {
  ActivityCategory,
  ChildProfile,
  FixedSchedule,
  Weekday,
} from './types';

export const DEFAULT_FAMILY_ID = 'family_default';
export const DEFAULT_CHILD_ID = 'child_01';

const WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5];
const WEEKENDS: Weekday[] = [6, 7];

export function createDefaultProfile(nowIso = new Date().toISOString()): ChildProfile {
  return {
    id: DEFAULT_CHILD_ID,
    familyId: DEFAULT_FAMILY_ID,
    name: '宝贝',
    gradeLabel: '小学四年级',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function createDefaultCategories(): ActivityCategory[] {
  return [
    {
      id: 'cat_study',
      familyId: DEFAULT_FAMILY_ID,
      name: '写作业/学习',
      group: 'learning',
      color: '#2563EB',
      icon: 'book-open',
      nfcCode: 'study',
      isArchived: false,
      sortOrder: 1,
    },
    {
      id: 'cat_read',
      familyId: DEFAULT_FAMILY_ID,
      name: '课外阅读',
      group: 'learning',
      color: '#0D9488',
      icon: 'book-marked',
      nfcCode: 'read',
      isArchived: false,
      sortOrder: 2,
    },
    {
      id: 'cat_sport',
      familyId: DEFAULT_FAMILY_ID,
      name: '运动/户外',
      group: 'health',
      color: '#16A34A',
      icon: 'dumbbell',
      nfcCode: 'sport',
      isArchived: false,
      sortOrder: 3,
    },
    {
      id: 'cat_game',
      familyId: DEFAULT_FAMILY_ID,
      name: '游戏/平板',
      group: 'entertainment',
      color: '#F59E0B',
      icon: 'gamepad-2',
      nfcCode: 'game',
      isArchived: false,
      sortOrder: 4,
    },
    {
      id: 'cat_tv',
      familyId: DEFAULT_FAMILY_ID,
      name: '电视/动画',
      group: 'entertainment',
      color: '#EA580C',
      icon: 'tv',
      nfcCode: 'tv',
      isArchived: false,
      sortOrder: 5,
    },
    {
      id: 'cat_buffer',
      familyId: DEFAULT_FAMILY_ID,
      name: '自由缓冲',
      group: 'buffer',
      color: '#64748B',
      icon: 'coffee',
      nfcCode: 'buffer',
      isArchived: false,
      sortOrder: 6,
    },
  ];
}

export function createDefaultFixedSchedules(childId = DEFAULT_CHILD_ID): FixedSchedule[] {
  return [
    {
      id: 'fix_wd_sleep_morning',
      childId,
      title: '晨间睡眠与洗漱',
      weekdays: WEEKDAYS,
      startMinute: 0,
      endMinute: 450, // 00:00 - 07:30
      isActive: true,
    },
    {
      id: 'fix_wd_school',
      childId,
      title: '上学与通勤',
      weekdays: WEEKDAYS,
      startMinute: 450,
      endMinute: 1050, // 07:30 - 17:30
      isActive: true,
    },
    {
      id: 'fix_wd_dinner',
      childId,
      title: '晚餐时间',
      weekdays: WEEKDAYS,
      startMinute: 1080,
      endMinute: 1125, // 18:00 - 18:45
      isActive: true,
    },
    {
      id: 'fix_wd_sleep_night',
      childId,
      title: '洗漱与夜间睡眠',
      weekdays: WEEKDAYS,
      startMinute: 1290,
      endMinute: 1440, // 21:30 - 24:00
      isActive: true,
    },
    {
      id: 'fix_we_sleep_morning',
      childId,
      title: '周末睡眠与早餐',
      weekdays: WEEKENDS,
      startMinute: 0,
      endMinute: 510, // 00:00 - 08:30
      isActive: true,
    },
    {
      id: 'fix_we_lunch',
      childId,
      title: '午餐与午休',
      weekdays: WEEKENDS,
      startMinute: 720,
      endMinute: 810, // 12:00 - 13:30
      isActive: true,
    },
    {
      id: 'fix_we_dinner',
      childId,
      title: '晚餐时间',
      weekdays: WEEKENDS,
      startMinute: 1080,
      endMinute: 1140, // 18:00 - 19:00
      isActive: true,
    },
    {
      id: 'fix_we_sleep_night',
      childId,
      title: '洗漱与夜间睡眠',
      weekdays: WEEKENDS,
      startMinute: 1320,
      endMinute: 1440, // 22:00 - 24:00
      isActive: true,
    },
  ];
}
