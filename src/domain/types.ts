/**
 * TimeCraft 核心数据契约（全项目唯一真相源）
 * 严格遵循 docs/02-数据模型与架构蓝图.md
 * 严禁在此文件引入任何 React、Dexie 或浏览器/平台 API。
 */

/** 星期几：1 = 周一 ... 7 = 周日 */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** 活动归属大类（用于占比汇总与周期复盘） */
export type CategoryGroup = 'learning' | 'health' | 'entertainment' | 'buffer';

/** 实际行为数据来源（预留 probe 给未来外部自动采集探针） */
export type BehaviorSource = 'nfc' | 'manual' | 'backfill' | 'probe';

/** 积分流水类型（预留 redeem 给未来积分兑换商城） */
export type PointEntryType =
  | 'plan_reward'
  | 'overtime_penalty'
  | 'manual_adjust'
  | 'redeem';

/** 表 1：孩子档案表 */
export interface ChildProfile {
  id: string;
  familyId: string;
  name: string;
  gradeLabel: string;
  createdAt: string;
  updatedAt: string;
}

/** 表 2：活动分类与 NFC 绑定表 */
export interface ActivityCategory {
  id: string;
  familyId: string;
  name: string;
  group: CategoryGroup;
  color: string;
  icon: string;
  /** 绑定的 NFC 短码（如 "study" / "game"），为空代表仅手动记录 */
  nfcCode: string | null;
  /** 软删除标记：归档后隐藏，但不破坏历史统计 */
  isArchived: boolean;
  sortOrder: number;
}

/** 表 3：硬性不可控时间模板表 */
export interface FixedSchedule {
  id: string;
  childId: string;
  title: string;
  weekdays: Weekday[];
  /** 起始分钟数，范围 0 ~ 1440 */
  startMinute: number;
  /** 结束分钟数，范围 0 ~ 1440（且大于 startMinute） */
  endMinute: number;
  isActive: boolean;
}

/** 表 4：可控时间预规划块表 */
export interface PlanBlock {
  id: string;
  childId: string;
  /** 日期字符串：YYYY-MM-DD */
  date: string;
  categoryId: string;
  title: string;
  startMinute: number;
  endMinute: number;
  plannedMinutes: number;
  targetPoints?: number;
  createdAt: string;
  updatedAt: string;
}

/** 表 5：实际行为记录流水表 */
export interface BehaviorLog {
  id: string;
  childId: string;
  /** 归属日期：YYYY-MM-DD */
  date: string;
  categoryId: string;
  /** ISO 时间戳 */
  startTime: string;
  /** ISO 时间戳；null 表示当前正在计时进行中 */
  endTime: string | null;
  /** 实际持续分钟数（进行中时为 0，结算时写入） */
  durationMinutes: number;
  source: BehaviorSource;
  /** 预留设备标签（如 ipad / tv / desk） */
  deviceTag?: string;
  /** 是否经过家长人工修正 */
  isEdited: boolean;
  note?: string;
}

/** 表 6：纯积分银行流水表 */
export interface PointLedgerEntry {
  id: string;
  childId: string;
  /** 记账日期：YYYY-MM-DD */
  date: string;
  /** 积分变动值（正数奖励，负数扣分） */
  delta: number;
  type: PointEntryType;
  reason: string;
  /** 关联周期标识（如 "2026-12-28" 或 "2026-W52"），防重复结算 */
  relatedPeriod?: string;
  createdAt: string;
}

/** 表 7：周总量配额表（按周设定分类目标或上限，不绑定每日具体时段） */
export interface WeeklyQuota {
  id: string;
  childId: string;
  /** 所属自然周周一日期：YYYY-MM-DD（如 "2027-01-04"） */
  weekStartDate: string;
  categoryId: string;
  /** 本周目标或上限总分钟数（正整数） */
  targetMinutes: number;
  updatedAt: string;
}

/** 分钟区间（0 ~ 1440） */
export interface TimeInterval {
  startMinute: number;
  endMinute: number;
}

/** 每日可控时间池计算结果 */
export interface TimePoolResult {
  weekday: Weekday;
  fixedSlots: TimeInterval[];
  controllableSlots: TimeInterval[];
  totalFixedMinutes: number;
  totalControllableMinutes: number;
}

/** 整周可控时间池汇总结果 */
export interface WeeklyTimePoolResult {
  byWeekday: Record<Weekday, TimePoolResult>;
  totalFixedMinutes: number;
  totalControllableMinutes: number;
}

/** NFC 一键触发状态机动作结果类型 */
export type NfcTapActionType =
  | 'started'
  | 'stopped'
  | 'switched'
  | 'ignored_debounce'
  | 'unknown_tag';

/** NFC 触发结果 */
export interface NfcTapOutcome {
  action: NfcTapActionType;
  nfcCode: string;
  startedLog?: BehaviorLog;
  stoppedLog?: BehaviorLog;
  message: string;
}

/** 一键 JSON 备份快照结构（兼容 v1 旧备份与 v2 含周配额备份） */
export interface BackupSnapshot {
  version: 1 | 2;
  exportedAt: string;
  profiles: ChildProfile[];
  categories: ActivityCategory[];
  fixedSchedules: FixedSchedule[];
  planBlocks: PlanBlock[];
  behaviorLogs: BehaviorLog[];
  pointLedger: PointLedgerEntry[];
  weeklyQuotas?: WeeklyQuota[];
}
