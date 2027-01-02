import type {
  ActivityCategory,
  BackupSnapshot,
  BehaviorLog,
  ChildProfile,
  FixedSchedule,
  PlanBlock,
  PointLedgerEntry,
  WeeklyQuota,
} from '../domain/types';

/**
 * 可插拔存储层统一契约（第 2 层）
 * V1 默认由 localDbAdapter (IndexedDB / Dexie) 实现。
 * 未来若需爸妈双手机同步或朋友云账号，只需新建 cloudAdapter 实现此接口即可，
 * domain 层与 ui 层零修改。
 */
export interface TimeCraftRepository {
  /** 首次启动若数据库为空，自动写入默认档案、分类与示例硬性作息 */
  seedIfEmpty(): Promise<void>;

  // 1. 孩子档案
  listProfiles(): Promise<ChildProfile[]>;
  saveProfile(profile: ChildProfile): Promise<void>;

  // 2. 活动分类
  listCategories(includeArchived?: boolean): Promise<ActivityCategory[]>;
  saveCategory(category: ActivityCategory): Promise<void>;

  // 3. 硬性时间模板
  listFixedSchedules(childId: string): Promise<FixedSchedule[]>;
  saveFixedSchedule(schedule: FixedSchedule): Promise<void>;
  deleteFixedSchedule(id: string): Promise<void>;

  // 4. 预规划时间块
  listPlanBlocksByDateRange(
    childId: string,
    startDate: string,
    endDate: string,
  ): Promise<PlanBlock[]>;
  savePlanBlock(block: PlanBlock): Promise<void>;
  savePlanBlocks(blocks: PlanBlock[]): Promise<void>;
  deletePlanBlock(id: string): Promise<void>;

  // 4.5 周总量配额
  listWeeklyQuotas(childId: string): Promise<WeeklyQuota[]>;
  saveWeeklyQuota(quota: WeeklyQuota): Promise<void>;
  saveWeeklyQuotas(quotas: WeeklyQuota[]): Promise<void>;
  deleteWeeklyQuota(id: string): Promise<void>;

  // 5. 实际行为记录流水
  listBehaviorLogsByDateRange(
    childId: string,
    startDate: string,
    endDate: string,
  ): Promise<BehaviorLog[]>;
  getActiveBehaviorLog(childId: string): Promise<BehaviorLog | undefined>;
  saveBehaviorLog(log: BehaviorLog): Promise<void>;
  deleteBehaviorLog(id: string): Promise<void>;

  // 6. 纯积分账本
  listPointLedger(childId: string): Promise<PointLedgerEntry[]>;
  addPointEntry(entry: PointLedgerEntry): Promise<void>;

  // 7. 备份与恢复（本地防丢双保险）
  exportBackup(): Promise<BackupSnapshot>;
  importBackup(snapshot: BackupSnapshot): Promise<void>;
}
