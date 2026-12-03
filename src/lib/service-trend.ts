import type { ImageTag } from './mock-data';
import type { ScanSnapshotPoint } from './api';

export const SNAPSHOT_LIMIT = 24;
export const TREND_COLORS = { down: '#39a77c', up: '#e25763', same: '#a8b4c4', baseline: '#cbd5e1' } as const;
export type Change = keyof typeof TREND_COLORS;
export interface TrendPoint {
  id: string;
  at: string;
  open: number;
  delta: number | null;
  change: Change;
}

export function latestImageTag<T extends Pick<ImageTag, 'id' | 'createdAt'>>(tags: T[]): T | undefined {
  const timestamp = (t: T) => { const v = Date.parse(t.createdAt); return Number.isFinite(v) ? v : -Infinity; };
  return [...tags].sort((a,b) => timestamp(b) - timestamp(a) || a.id.localeCompare(b.id))[0];
}

/** Actual import observations only. The legacy API fallback is not a historical scan point. */
export function serviceTrend(snapshots: ScanSnapshotPoint[], tagId: string, limit = SNAPSHOT_LIMIT): TrendPoint[] {
  const rows = snapshots.filter(s => s.id !== tagId && s.importedAt && Number.isFinite(Date.parse(s.importedAt)) && Number.isInteger(s.open) && s.open >= 0)
    .sort((a,b) => Date.parse(a.importedAt!) - Date.parse(b.importedAt!) || a.id.localeCompare(b.id))
    .slice(-Math.max(1,limit));
  return rows.map((r,i) => {
    const delta = i ? r.open - rows[i-1].open : null;
    const change: Change = delta === null ? 'baseline' : delta < 0 ? 'down' : delta > 0 ? 'up' : 'same';
    return {id:r.id,at:r.importedAt!,open:r.open,delta,change};
  });
}

/** Even spacing is by import sequence, not elapsed time. Zero-based Y scale per tag. */
export function trendCoordinates(points: TrendPoint[], width = 208, height = 34, padding = 5) {
  const max = Math.max(1, ...points.map(p => p.open));
  return points.map((p,i) => ({ ...p,
    x: points.length === 1 ? width/2 : padding + i*(width-2*padding)/(points.length-1),
    y: height-padding-(p.open/max)*(height-2*padding),
  }));
}
