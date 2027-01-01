/**
 * 平台层：NFC 双通道统一桥接（第 3 层）
 *
 * 通道 A（V1 路线 A / PWA）：通过网址参数 ?nfc=<code> 触发（鸿蒙 7.0 / iOS / 安卓全原生支持）
 * 通道 B（未来路线 B / 鸿蒙 .hap 原生壳）：由 ArkWeb 注入调用 window.__TIMECRAFT_NFC_TAP__(code)
 * 通道 C（开发调试/无贴纸时）：界面内模拟调用 simulateNfcTap(code)
 */

export type NfcTapHandler = (nfcCode: string) => void;

declare global {
  interface Window {
    __TIMECRAFT_NFC_TAP__?: (nfcCode: string) => void;
  }
}

const listeners = new Set<NfcTapHandler>();

function dispatchTap(rawCode: string): void {
  const normalized = rawCode.trim().toLowerCase();
  if (!normalized) return;
  for (const listener of listeners) {
    listener(normalized);
  }
}

/**
 * 读取并立即清理当前网址上的 ?nfc=xxx 查询参数（供首屏原子启动极速消费）
 */
export function consumeInitialNfcUrlParam(): string | null {
  const url = new URL(window.location.href);
  const nfcParam = url.searchParams.get('nfc');
  if (!nfcParam) return null;
  url.searchParams.delete('nfc');
  window.history.replaceState({}, '', url.toString());
  const normalized = nfcParam.trim().toLowerCase();
  return normalized || null;
}

/**
 * 启动 NFC 实时桥接监听：挂载路线 B 原生钩子，并监听运行期间的触发事件
 */
export function initNfcBridge(
  handler: NfcTapHandler,
  options?: { consumeUrlParam?: boolean },
): () => void {
  listeners.add(handler);

  // 路线 B 预留钩子 2：供鸿蒙 ArkWeb / Capacitor 原生壳直接调用
  window.__TIMECRAFT_NFC_TAP__ = (nfcCode: string) => {
    dispatchTap(nfcCode);
  };

  if (options?.consumeUrlParam !== false) {
    const initial = consumeInitialNfcUrlParam();
    if (initial) {
      dispatchTap(initial);
    }
  }

  return () => {
    listeners.delete(handler);
  };
}

/**
 * 电脑预览或未贴 NFC 贴纸时的统一触发入口
 */
export function simulateNfcTap(nfcCode: string): void {
  dispatchTap(nfcCode);
}
