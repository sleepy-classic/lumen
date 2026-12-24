import type { Locale } from './types';
import { intlLocale, type StringKey } from './strings';
import { clamp, isFiniteNumber } from './util';

export interface StorageCategory {
  id: string;
  labelKey: StringKey;
  bytes(): Promise<number> | number;
  clear(): Promise<void> | void;
}

export interface StorageEstimateLike {
  usage?: number;
  quota?: number;
}

export interface StorageReportEntry {
  id: string;
  labelKey: StringKey;
  bytes: number;
  /** Share of the summed category bytes, 0..1. */
  share: number;
}

export interface StorageReport {
  /** True when the browser reported usage and quota. */
  supported: boolean;
  persisted: boolean | null;
  usage: number;
  quota: number;
  /** usage / quota in percent, 0..100. 0 when no quota is known. */
  percentUsed: number;
  /** Sum of all category byte counts. */
  categoryTotal: number;
  categories: StorageReportEntry[];
}

export interface StorageReporterOptions {
  categories: StorageCategory[];
  /** Overrides `navigator.storage.estimate`. Pass null to disable. */
  estimate?: (() => Promise<StorageEstimateLike>) | null;
  /** Overrides `navigator.storage.persisted`. Pass null to disable. */
  persisted?: (() => Promise<boolean>) | null;
}

/** Formats bytes with decimal units (1 kB = 1000 B) in the given locale. */
export function formatBytes(bytes: number, locale: Locale = 'en'): string {
  const units = ['B', 'kB', 'MB', 'GB', 'TB'];
  let value = isFiniteNumber(bytes) ? Math.max(0, bytes) : 0;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  let formatted: string;
  try {
    formatted = new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: digits }).format(value);
  } catch {
    formatted = value.toFixed(digits);
  }
  return `${formatted} ${units[unit]}`;
}

interface NavigatorStorageLike {
  storage?: {
    estimate?: () => Promise<StorageEstimateLike>;
    persisted?: () => Promise<boolean>;
  };
}

/** Storage numbers for the settings panel: browser usage and quota plus per-category byte counts. */
export class StorageReporter {
  private readonly categories: StorageCategory[];
  private readonly estimateFn: (() => Promise<StorageEstimateLike>) | null;
  private readonly persistedFn: (() => Promise<boolean>) | null;

  constructor(options: StorageReporterOptions) {
    this.categories = [...options.categories];
    const storage =
      typeof navigator !== 'undefined' ? (navigator as unknown as NavigatorStorageLike).storage : undefined;
    if (options.estimate !== undefined) {
      this.estimateFn = options.estimate;
    } else {
      const estimate = storage?.estimate;
      this.estimateFn = typeof estimate === 'function' ? () => estimate.call(storage) : null;
    }
    if (options.persisted !== undefined) {
      this.persistedFn = options.persisted;
    } else {
      const persisted = storage?.persisted;
      this.persistedFn = typeof persisted === 'function' ? () => persisted.call(storage) : null;
    }
  }

  get supported(): boolean {
    return this.estimateFn !== null;
  }

  async report(): Promise<StorageReport> {
    const entries: StorageReportEntry[] = [];
    let categoryTotal = 0;
    for (const category of this.categories) {
      let bytes = 0;
      try {
        const value = await category.bytes();
        bytes = isFiniteNumber(value) ? Math.max(0, Math.round(value)) : 0;
      } catch {
        bytes = 0;
      }
      entries.push({ id: category.id, labelKey: category.labelKey, bytes, share: 0 });
      categoryTotal += bytes;
    }
    for (const entry of entries) entry.share = categoryTotal > 0 ? entry.bytes / categoryTotal : 0;

    let usage: number | null = null;
    let quota = 0;
    if (this.estimateFn) {
      try {
        const estimate = await this.estimateFn();
        if (estimate && isFiniteNumber(estimate.usage)) usage = Math.max(0, estimate.usage);
        if (estimate && isFiniteNumber(estimate.quota)) quota = Math.max(0, estimate.quota);
      } catch {
        usage = null;
      }
    }
    let persisted: boolean | null = null;
    if (this.persistedFn) {
      try {
        persisted = await this.persistedFn();
      } catch {
        persisted = null;
      }
    }
    const finalUsage = usage !== null ? usage : categoryTotal;
    return {
      supported: this.estimateFn !== null && usage !== null,
      persisted,
      usage: finalUsage,
      quota,
      percentUsed: quota > 0 ? clamp((finalUsage / quota) * 100, 0, 100) : 0,
      categoryTotal,
      categories: entries,
    };
  }

  async clearCategory(id: string): Promise<boolean> {
    const category = this.categories.find((entry) => entry.id === id);
    if (!category) return false;
    try {
      await category.clear();
      return true;
    } catch {
      return false;
    }
  }
}
