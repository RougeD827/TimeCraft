import Dexie, { type EntityTable } from 'dexie';
import {
  createDefaultCategories,
  createDefaultFixedSchedules,
  createDefaultProfile,
} from '../domain/defaults';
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
import type { TimeCraftRepository } from './repository';

class TimeCraftDexieDb extends Dexie {
  profiles!: EntityTable<ChildProfile, 'id'>;
  categories!: EntityTable<ActivityCategory, 'id'>;
  fixedSchedules!: EntityTable<FixedSchedule, 'id'>;
  planBlocks!: EntityTable<PlanBlock, 'id'>;
  behaviorLogs!: EntityTable<BehaviorLog, 'id'>;
  pointLedger!: EntityTable<PointLedgerEntry, 'id'>;
  weeklyQuotas!: EntityTable<WeeklyQuota, 'id'>;

  constructor() {
    super('TimeCraftLocalDB');
    this.version(1).stores({
      profiles: 'id, familyId',
      categories: 'id, familyId, nfcCode, sortOrder',
      fixedSchedules: 'id, childId',
      planBlocks: 'id, childId, date, [childId+date]',
      behaviorLogs: 'id, childId, date, [childId+date], endTime',
      pointLedger: 'id, childId, date, createdAt',
    });
    this.version(2).stores({
      profiles: 'id, familyId',
      categories: 'id, familyId, nfcCode, sortOrder',
      fixedSchedules: 'id, childId',
      planBlocks: 'id, childId, date, [childId+date]',
      behaviorLogs: 'id, childId, date, [childId+date], endTime',
      pointLedger: 'id, childId, date, createdAt',
      weeklyQuotas: 'id, childId, weekStartDate, [childId+weekStartDate]',
    });
  }
}

const db = new TimeCraftDexieDb();

/**
 * 主动向浏览器请求持久化存储权限，降低手机闲置清理缓存风险
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}

export class LocalDbAdapter implements TimeCraftRepository {
  async seedIfEmpty(): Promise<void> {
    const count = await db.profiles.count();
    if (count > 0) return;

    const profile = createDefaultProfile();
    const categories = createDefaultCategories();
    const fixedSchedules = createDefaultFixedSchedules(profile.id);

    await db.transaction(
      'rw',
      db.profiles,
      db.categories,
      db.fixedSchedules,
      async () => {
        await db.profiles.put(profile);
        await db.categories.bulkPut(categories);
        await db.fixedSchedules.bulkPut(fixedSchedules);
      },
    );
  }

  async listProfiles(): Promise<ChildProfile[]> {
    return db.profiles.toArray();
  }

  async saveProfile(profile: ChildProfile): Promise<void> {
    await db.profiles.put(profile);
  }

  async listCategories(includeArchived = false): Promise<ActivityCategory[]> {
    const list = await db.categories.orderBy('sortOrder').toArray();
    return includeArchived ? list : list.filter((c) => !c.isArchived);
  }

  async saveCategory(category: ActivityCategory): Promise<void> {
    await db.categories.put(category);
  }

  async listFixedSchedules(childId: string): Promise<FixedSchedule[]> {
    return db.fixedSchedules.where('childId').equals(childId).toArray();
  }

  async saveFixedSchedule(schedule: FixedSchedule): Promise<void> {
    await db.fixedSchedules.put(schedule);
  }

  async deleteFixedSchedule(id: string): Promise<void> {
    await db.fixedSchedules.delete(id);
  }

  async listPlanBlocksByDateRange(
    childId: string,
    startDate: string,
    endDate: string,
  ): Promise<PlanBlock[]> {
    return db.planBlocks
      .where('[childId+date]')
      .between([childId, startDate], [childId, endDate], true, true)
      .toArray();
  }

  async savePlanBlock(block: PlanBlock): Promise<void> {
    await db.planBlocks.put(block);
  }

  async savePlanBlocks(blocks: PlanBlock[]): Promise<void> {
    if (blocks.length === 0) return;
    await db.planBlocks.bulkPut(blocks);
  }

  async deletePlanBlock(id: string): Promise<void> {
    await db.planBlocks.delete(id);
  }

  async listWeeklyQuotas(childId: string): Promise<WeeklyQuota[]> {
    return db.weeklyQuotas.where('childId').equals(childId).toArray();
  }

  async saveWeeklyQuota(quota: WeeklyQuota): Promise<void> {
    await db.weeklyQuotas.put(quota);
  }

  async saveWeeklyQuotas(quotas: WeeklyQuota[]): Promise<void> {
    if (quotas.length === 0) return;
    await db.weeklyQuotas.bulkPut(quotas);
  }

  async deleteWeeklyQuota(id: string): Promise<void> {
    await db.weeklyQuotas.delete(id);
  }

  async listBehaviorLogsByDateRange(
    childId: string,
    startDate: string,
    endDate: string,
  ): Promise<BehaviorLog[]> {
    return db.behaviorLogs
      .where('[childId+date]')
      .between([childId, startDate], [childId, endDate], true, true)
      .toArray();
  }

  async getActiveBehaviorLog(childId: string): Promise<BehaviorLog | undefined> {
    const all = await db.behaviorLogs.where('childId').equals(childId).toArray();
    return all.find((log) => log.endTime === null);
  }

  async saveBehaviorLog(log: BehaviorLog): Promise<void> {
    await db.behaviorLogs.put(log);
  }

  async deleteBehaviorLog(id: string): Promise<void> {
    await db.behaviorLogs.delete(id);
  }

  async listPointLedger(childId: string): Promise<PointLedgerEntry[]> {
    const list = await db.pointLedger.where('childId').equals(childId).toArray();
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async addPointEntry(entry: PointLedgerEntry): Promise<void> {
    await db.pointLedger.put(entry);
  }

  async exportBackup(): Promise<BackupSnapshot> {
    const [
      profiles,
      categories,
      fixedSchedules,
      planBlocks,
      behaviorLogs,
      pointLedger,
      weeklyQuotas,
    ] = await Promise.all([
      db.profiles.toArray(),
      db.categories.toArray(),
      db.fixedSchedules.toArray(),
      db.planBlocks.toArray(),
      db.behaviorLogs.toArray(),
      db.pointLedger.toArray(),
      db.weeklyQuotas.toArray(),
    ]);

    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      profiles,
      categories,
      fixedSchedules,
      planBlocks,
      behaviorLogs,
      pointLedger,
      weeklyQuotas,
    };
  }

  async importBackup(snapshot: BackupSnapshot): Promise<void> {
    if (snapshot.version !== 1 && snapshot.version !== 2) {
      throw new Error(`不支持的备份文件版本：${String(snapshot.version)}`);
    }

    await db.transaction(
      'rw',
      [
        db.profiles,
        db.categories,
        db.fixedSchedules,
        db.planBlocks,
        db.behaviorLogs,
        db.pointLedger,
        db.weeklyQuotas,
      ],
      async () => {
        await Promise.all([
          db.profiles.clear(),
          db.categories.clear(),
          db.fixedSchedules.clear(),
          db.planBlocks.clear(),
          db.behaviorLogs.clear(),
          db.pointLedger.clear(),
          db.weeklyQuotas.clear(),
        ]);

        await Promise.all([
          db.profiles.bulkPut(snapshot.profiles),
          db.categories.bulkPut(snapshot.categories),
          db.fixedSchedules.bulkPut(snapshot.fixedSchedules),
          db.planBlocks.bulkPut(snapshot.planBlocks),
          db.behaviorLogs.bulkPut(snapshot.behaviorLogs),
          db.pointLedger.bulkPut(snapshot.pointLedger),
          db.weeklyQuotas.bulkPut(snapshot.weeklyQuotas ?? []),
        ]);
      },
    );
  }
}

export const storageRepo: TimeCraftRepository = new LocalDbAdapter();
