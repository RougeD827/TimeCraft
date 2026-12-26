import type { ChildProfile, PointLedgerEntry } from '../../domain/types';

export interface PointsPageProps {
  profile: ChildProfile;
  pointLedger: PointLedgerEntry[];
  onAddPointEntry: (entry: PointLedgerEntry) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/**
 * M4 占位组件：将由 WO-007 完整实现
 */
export function PointsPage(_props: PointsPageProps) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-sm text-slate-500">
      纯积分账本页即将由 WO-007 实现。
    </div>
  );
}
