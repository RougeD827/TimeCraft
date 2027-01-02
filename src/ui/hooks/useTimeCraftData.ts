import { useCallback, useEffect, useState } from 'react';
import { processNfcTap } from '../../domain/nfcStateMachine';
import type {
  ActivityCategory,
  BackupSnapshot,
  BehaviorLog,
  BehaviorSource,
  ChildProfile,
  FixedSchedule,
  NfcTapOutcome,
  PlanBlock,
  PointLedgerEntry,
  WeeklyQuota,
} from '../../domain/types';
import { downloadBackupJson, parseBackupFile } from '../../platform/backupBridge';
import { consumeInitialNfcUrlParam, initNfcBridge } from '../../platform/nfcBridge';
import { requestPersistentStorage, storageRepo } from '../../storage/localDbAdapter';
import { addDays, getTodayDateStr } from '../utils/dateHelpers';

export interface TimeCraftState {
  ready: boolean;
  profile: ChildProfile | null;
  categories: ActivityCategory[];
  allCategories: ActivityCategory[];
  fixedSchedules: FixedSchedule[];
  planBlocks: PlanBlock[];
  weeklyQuotas: WeeklyQuota[];
  behaviorLogs: BehaviorLog[];
  activeLog: BehaviorLog | undefined;
  pointLedger: PointLedgerEntry[];
  lastToast: string | null;
}

export interface TimeCraftActions {
  clearToast: () => void;
  showToast: (msg: string) => void;
  refreshAll: () => Promise<void>;
  saveProfile: (profile: ChildProfile) => Promise<void>;
  saveCategory: (category: ActivityCategory) => Promise<void>;
  saveFixedSchedule: (schedule: FixedSchedule) => Promise<void>;
  deleteFixedSchedule: (id: string) => Promise<void>;
  savePlanBlock: (block: PlanBlock) => Promise<void>;
  savePlanBlocks: (blocks: PlanBlock[]) => Promise<void>;
  deletePlanBlock: (id: string) => Promise<void>;
  saveWeeklyQuota: (quota: WeeklyQuota) => Promise<void>;
  saveWeeklyQuotas: (quotas: WeeklyQuota[]) => Promise<void>;
  deleteWeeklyQuota: (id: string) => Promise<void>;
  triggerNfcTap: (
    nfcCode: string,
    source?: BehaviorSource,
    deviceTag?: string,
  ) => Promise<NfcTapOutcome | null>;
  saveBehaviorLog: (log: BehaviorLog) => Promise<void>;
  deleteBehaviorLog: (id: string) => Promise<void>;
  addPointEntry: (entry: PointLedgerEntry) => Promise<void>;
  exportBackup: () => Promise<void>;
  importBackupFile: (file: File) => Promise<void>;
}

/**
 * 全应用统一数据状态总线（封装所有第 2 层存储与第 3 层 NFC 桥接）
 * 各页面只需通过 Props 接收数据与动作函数，互不耦合。
 */
export function useTimeCraftData(): TimeCraftState & TimeCraftActions {
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<ChildProfile | null>(null);
  const [allCategories, setAllCategories] = useState<ActivityCategory[]>([]);
  const [fixedSchedules, setFixedSchedules] = useState<FixedSchedule[]>([]);
  const [planBlocks, setPlanBlocks] = useState<PlanBlock[]>([]);
  const [weeklyQuotas, setWeeklyQuotas] = useState<WeeklyQuota[]>([]);
  const [behaviorLogs, setBehaviorLogs] = useState<BehaviorLog[]>([]);
  const [activeLog, setActiveLog] = useState<BehaviorLog | undefined>(undefined);
  const [pointLedger, setPointLedger] = useState<PointLedgerEntry[]>([]);
  const [lastToast, setLastToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setLastToast(msg);
  }, []);

  const clearToast = useCallback(() => {
    setLastToast(null);
  }, []);

  const refreshAll = useCallback(async () => {
    await storageRepo.seedIfEmpty();
    const profiles = await storageRepo.listProfiles();
    const first = profiles[0] ?? null;
    const cats = await storageRepo.listCategories(true);

    if (!first) {
      setProfile(null);
      setAllCategories(cats);
      setReady(true);
      return;
    }

    const today = getTodayDateStr();
    // 预加载前后 90 天数据（足够覆盖多周规划、历史总结与下周预排）
    const rangeStart = addDays(today, -90);
    const rangeEnd = addDays(today, 30);

    const [schedules, plans, quotas, logs, active, ledger] = await Promise.all([
      storageRepo.listFixedSchedules(first.id),
      storageRepo.listPlanBlocksByDateRange(first.id, rangeStart, rangeEnd),
      storageRepo.listWeeklyQuotas(first.id),
      storageRepo.listBehaviorLogsByDateRange(first.id, rangeStart, rangeEnd),
      storageRepo.getActiveBehaviorLog(first.id),
      storageRepo.listPointLedger(first.id),
    ]);

    setProfile(first);
    setAllCategories(cats);
    setFixedSchedules(schedules);
    setPlanBlocks(plans);
    setWeeklyQuotas(quotas);
    setBehaviorLogs(logs);
    setActiveLog(active);
    setPointLedger(ledger);
    setReady(true);
  }, []);

  const triggerNfcTap = useCallback(
    async (
      nfcCode: string,
      source: BehaviorSource = 'nfc',
      deviceTag?: string,
    ): Promise<NfcTapOutcome | null> => {
      await storageRepo.seedIfEmpty();
      const profiles = await storageRepo.listProfiles();
      const currentProfile = profiles[0];
      if (!currentProfile) return null;

      const [cats, currentActive] = await Promise.all([
        storageRepo.listCategories(true),
        storageRepo.getActiveBehaviorLog(currentProfile.id),
      ]);

      const outcome = processNfcTap(nfcCode, cats, currentActive, {
        childId: currentProfile.id,
        now: new Date(),
        source,
        deviceTag,
      });

      if (outcome.stoppedLog) {
        await storageRepo.saveBehaviorLog(outcome.stoppedLog);
      }
      if (outcome.startedLog) {
        await storageRepo.saveBehaviorLog(outcome.startedLog);
      }

      setLastToast(outcome.message);
      await refreshAll();
      return outcome;
    },
    [refreshAll],
  );

  useEffect(() => {
    // 后台静默请求持久化存储，绝不阻塞首屏渲染
    void requestPersistentStorage();

    // 合并首屏初始化与首次 ?nfc= 参数消费为单次原子流程，消除二次读库闪烁
    void (async () => {
      const initialNfc = consumeInitialNfcUrlParam();
      if (initialNfc) {
        await triggerNfcTap(initialNfc, 'nfc');
      } else {
        await refreshAll();
      }
    })();
  }, [refreshAll, triggerNfcTap]);

  useEffect(() => {
    return initNfcBridge(
      (code) => {
        void triggerNfcTap(code, 'nfc');
      },
      { consumeUrlParam: false },
    );
  }, [triggerNfcTap]);

  const saveProfile = useCallback(
    async (next: ChildProfile) => {
      await storageRepo.saveProfile({
        ...next,
        updatedAt: new Date().toISOString(),
      });
      await refreshAll();
      showToast('孩子档案已保存');
    },
    [refreshAll, showToast],
  );

  const saveCategory = useCallback(
    async (category: ActivityCategory) => {
      await storageRepo.saveCategory(category);
      await refreshAll();
      showToast(`分类「${category.name}」已保存`);
    },
    [refreshAll, showToast],
  );

  const saveFixedSchedule = useCallback(
    async (schedule: FixedSchedule) => {
      await storageRepo.saveFixedSchedule(schedule);
      await refreshAll();
      showToast(`硬性作息「${schedule.title}」已保存`);
    },
    [refreshAll, showToast],
  );

  const deleteFixedSchedule = useCallback(
    async (id: string) => {
      await storageRepo.deleteFixedSchedule(id);
      await refreshAll();
      showToast('已删除该条硬性作息');
    },
    [refreshAll, showToast],
  );

  const savePlanBlock = useCallback(
    async (block: PlanBlock) => {
      await storageRepo.savePlanBlock({
        ...block,
        updatedAt: new Date().toISOString(),
      });
      await refreshAll();
    },
    [refreshAll],
  );

  const savePlanBlocks = useCallback(
    async (blocks: PlanBlock[]) => {
      const nowIso = new Date().toISOString();
      await storageRepo.savePlanBlocks(
        blocks.map((block) => ({
          ...block,
          updatedAt: nowIso,
        })),
      );
      await refreshAll();
    },
    [refreshAll],
  );

  const deletePlanBlock = useCallback(
    async (id: string) => {
      await storageRepo.deletePlanBlock(id);
      await refreshAll();
    },
    [refreshAll],
  );

  const saveWeeklyQuota = useCallback(
    async (quota: WeeklyQuota) => {
      await storageRepo.saveWeeklyQuota({
        ...quota,
        updatedAt: new Date().toISOString(),
      });
      await refreshAll();
    },
    [refreshAll],
  );

  const saveWeeklyQuotas = useCallback(
    async (quotas: WeeklyQuota[]) => {
      const nowIso = new Date().toISOString();
      await storageRepo.saveWeeklyQuotas(
        quotas.map((quota) => ({
          ...quota,
          updatedAt: nowIso,
        })),
      );
      await refreshAll();
    },
    [refreshAll],
  );

  const deleteWeeklyQuota = useCallback(
    async (id: string) => {
      await storageRepo.deleteWeeklyQuota(id);
      await refreshAll();
    },
    [refreshAll],
  );

  const saveBehaviorLog = useCallback(
    async (log: BehaviorLog) => {
      await storageRepo.saveBehaviorLog(log);
      await refreshAll();
      showToast('行为记录已更新');
    },
    [refreshAll, showToast],
  );

  const deleteBehaviorLog = useCallback(
    async (id: string) => {
      await storageRepo.deleteBehaviorLog(id);
      await refreshAll();
      showToast('行为记录已删除');
    },
    [refreshAll, showToast],
  );

  const addPointEntry = useCallback(
    async (entry: PointLedgerEntry) => {
      await storageRepo.addPointEntry(entry);
      await refreshAll();
      showToast('积分记录已入账');
    },
    [refreshAll, showToast],
  );

  const exportBackup = useCallback(async () => {
    const snapshot: BackupSnapshot = await storageRepo.exportBackup();
    downloadBackupJson(snapshot);
    showToast('本地数据备份 JSON 已导出');
  }, [showToast]);

  const importBackupFile = useCallback(
    async (file: File) => {
      const snapshot = await parseBackupFile(file);
      await storageRepo.importBackup(snapshot);
      await refreshAll();
      showToast('数据已从备份文件完整恢复');
    },
    [refreshAll, showToast],
  );

  const categories = allCategories.filter((c) => !c.isArchived);

  return {
    ready,
    profile,
    categories,
    allCategories,
    fixedSchedules,
    planBlocks,
    weeklyQuotas,
    behaviorLogs,
    activeLog,
    pointLedger,
    lastToast,
    clearToast,
    showToast,
    refreshAll,
    saveProfile,
    saveCategory,
    saveFixedSchedule,
    deleteFixedSchedule,
    savePlanBlock,
    savePlanBlocks,
    deletePlanBlock,
    saveWeeklyQuota,
    saveWeeklyQuotas,
    deleteWeeklyQuota,
    triggerNfcTap,
    saveBehaviorLog,
    deleteBehaviorLog,
    addPointEntry,
    exportBackup,
    importBackupFile,
  };
}
