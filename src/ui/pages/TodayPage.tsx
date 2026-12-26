import type {
  ActivityCategory,
  BehaviorLog,
  BehaviorSource,
  ChildProfile,
  FixedSchedule,
  NfcTapOutcome,
  PlanBlock,
} from '../../domain/types';

export interface TodayPageProps {
  profile: ChildProfile;
  categories: ActivityCategory[];
  allCategories: ActivityCategory[];
  fixedSchedules: FixedSchedule[];
  planBlocks: PlanBlock[];
  behaviorLogs: BehaviorLog[];
  activeLog: BehaviorLog | undefined;
  onTriggerNfcTap: (
    nfcCode: string,
    source?: BehaviorSource,
    deviceTag?: string,
  ) => Promise<NfcTapOutcome | null>;
  onSaveBehaviorLog: (log: BehaviorLog) => Promise<void>;
  onDeleteBehaviorLog: (id: string) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/**
 * M3 占位组件：将由 WO-006 完整实现
 */
export function TodayPage(_props: TodayPageProps) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-sm text-slate-500">
      今日看板与 NFC 实时计时页即将由 WO-006 实现。
    </div>
  );
}
