import type {
  ActivityCategory,
  BehaviorLog,
  ChildProfile,
  PlanBlock,
  PointLedgerEntry,
} from '../../domain/types';

export interface SummaryPageProps {
  profile: ChildProfile;
  allCategories: ActivityCategory[];
  planBlocks: PlanBlock[];
  behaviorLogs: BehaviorLog[];
  pointLedger: PointLedgerEntry[];
  onAddPointEntry: (entry: PointLedgerEntry) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/**
 * M4 占位组件：将由 WO-007 完整实现
 */
export function SummaryPage(_props: SummaryPageProps) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-sm text-slate-500">
      周期总结页即将由 WO-007 实现。
    </div>
  );
}
