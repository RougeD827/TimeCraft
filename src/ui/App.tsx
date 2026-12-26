import { useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  CalendarClock,
  Clock,
  Nfc,
  Settings,
} from 'lucide-react';
import type { ActivityCategory, ChildProfile } from '../domain/types';
import { initNfcBridge, simulateNfcTap } from '../platform/nfcBridge';
import { requestPersistentStorage, storageRepo } from '../storage/localDbAdapter';

type TabKey = 'today' | 'plan' | 'summary' | 'points' | 'settings';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof Clock }> = [
  { key: 'today', label: '今日', icon: Clock },
  { key: 'plan', label: '规划', icon: CalendarClock },
  { key: 'summary', label: '总结', icon: BarChart3 },
  { key: 'points', label: '积分', icon: Award },
  { key: 'settings', label: '设置', icon: Settings },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [profile, setProfile] = useState<ChildProfile | null>(null);
  const [categories, setCategories] = useState<ActivityCategory[]>([]);
  const [fixedCount, setFixedCount] = useState(0);
  const [lastNfcSignal, setLastNfcSignal] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      await requestPersistentStorage();
      await storageRepo.seedIfEmpty();
      const profiles = await storageRepo.listProfiles();
      const firstProfile = profiles[0] ?? null;
      const cats = await storageRepo.listCategories();
      const schedules = firstProfile
        ? await storageRepo.listFixedSchedules(firstProfile.id)
        : [];
      if (!mounted) return;
      setProfile(firstProfile);
      setCategories(cats);
      setFixedCount(schedules.length);
      setReady(true);
    }
    void bootstrap();

    const cleanupNfc = initNfcBridge((code) => {
      setLastNfcSignal(`收到 NFC 信号：${code}（M3 里程碑将接入自动计时状态机）`);
    });

    return () => {
      mounted = false;
      cleanupNfc();
    };
  }, []);

  return (
    <div className="mx-auto flex h-full max-w-md flex-col bg-slate-50 text-slate-900 shadow-sm">
      {/* 顶部栏 */}
      <header className="flex items-center justify-between border-b border-slate-200/80 bg-white px-4 py-3.5">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            TimeCraft 时光匠
          </h1>
          <p className="text-xs text-slate-500">
            {profile ? `${profile.name} · ${profile.gradeLabel}` : '正在加载本地数据…'}
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
          <Nfc className="h-3.5 w-3.5" />
          M0 骨架就绪
        </span>
      </header>

      {/* 主内容区 */}
      <main className="flex-1 overflow-y-auto px-4 py-4">
        {lastNfcSignal && (
          <div className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs text-indigo-800">
            {lastNfcSignal}
          </div>
        )}

        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <h2 className="text-sm font-semibold text-slate-800">
            当前页面：{NAV_ITEMS.find((i) => i.key === activeTab)?.label}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            4 层可插拔骨架已启动，本地 IndexedDB 数据库连接正常。后续将按里程碑（M1 → M4）逐块填充完整业务功能。
          </p>

          <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-lg font-bold text-slate-900">
                {ready ? categories.length : '-'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">默认活动分类</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-lg font-bold text-slate-900">
                {ready ? fixedCount : '-'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">硬性作息模板</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="text-lg font-bold text-emerald-600">本地</div>
              <div className="mt-0.5 text-[11px] text-slate-500">IndexedDB 离线</div>
            </div>
          </div>
        </section>

        {/* NFC 通道预测试卡片 */}
        <section className="mt-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            NFC 双通道桥接测试（模拟刷贴纸）
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => cat.nfcCode && simulateNfcTap(cat.nfcCode)}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 active:scale-95"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: cat.color }}
                />
                {cat.name}
              </button>
            ))}
          </div>
        </section>
      </main>

      {/* 底部 5 标签导航 */}
      <nav className="grid grid-cols-5 border-t border-slate-200/80 bg-white px-1 py-2">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex flex-col items-center gap-1 rounded-xl py-1 text-[11px] font-medium transition-colors ${
                isActive ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
