import type { BackupSnapshot } from '../domain/types';

/**
 * 将本地数据导出为 JSON 文件下载到手机/电脑
 */
export function downloadBackupJson(snapshot: BackupSnapshot): void {
  const datePart = snapshot.exportedAt.slice(0, 10);
  const filename = `timecraft-backup-${datePart}.json`;
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * 读取用户选择的 JSON 备份文件并做基础结构校验
 */
export async function parseBackupFile(file: File): Promise<BackupSnapshot> {
  const text = await file.text();
  const parsed: unknown = JSON.parse(text);
  const version =
    typeof parsed === 'object' && parsed !== null && 'version' in parsed
      ? (parsed as { version: unknown }).version
      : undefined;
  if (version !== 1 && version !== 2) {
    throw new Error('备份文件格式无效或版本不兼容');
  }
  return parsed as BackupSnapshot;
}
