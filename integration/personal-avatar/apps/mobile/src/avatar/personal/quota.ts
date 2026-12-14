/**
 * Usage limits of generation (per device/user, enforced client-side for UX; the backend MUST enforce the same
 * limits server-side, the client cannot be trusted). Demo generations are not counted.
 */
import type { KeyValue } from "./storage";

export type QuotaPolicy = {
  perDay: number;
  perMonth: number;
  /** Minimum time between two generations. */
  cooldownMs: number;
};

/** Default: first avatar + 2 regenerations a day, 10 a month (≈ $0.30–0.40/month/user at API prices, worst case). */
export const DEFAULT_QUOTA: QuotaPolicy = { perDay: 3, perMonth: 10, cooldownMs: 30_000 };

const DAY = 86_400_000;
const MONTH = 30 * DAY;
const KEY = "evolv.personalAvatar.usage.v1";

export type QuotaDecision = { ok: true; remainingToday: number } | { ok: false; reason: "daily" | "monthly" | "cooldown"; retryAfterMs: number };

export class UsageLimiter {
  constructor(private readonly kv: KeyValue, private readonly policy: QuotaPolicy = DEFAULT_QUOTA) {}

  private async load(now: number): Promise<number[]> {
    let list: number[] = [];
    try {
      const raw = await this.kv.getItem(KEY);
      const v: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(v)) list = v.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
    } catch {
      list = [];
    }
    return list.filter((t) => now - t < MONTH && t <= now + 60_000).sort((a, b) => a - b);
  }

  async check(now: number): Promise<QuotaDecision> {
    const list = await this.load(now);
    const last = list[list.length - 1];
    if (last !== undefined && now - last < this.policy.cooldownMs) return { ok: false, reason: "cooldown", retryAfterMs: this.policy.cooldownMs - (now - last) };
    const today = list.filter((t) => now - t < DAY);
    if (today.length >= this.policy.perDay) return { ok: false, reason: "daily", retryAfterMs: today[0]! + DAY - now };
    if (list.length >= this.policy.perMonth) return { ok: false, reason: "monthly", retryAfterMs: list[0]! + MONTH - now };
    return { ok: true, remainingToday: this.policy.perDay - today.length };
  }

  /** Called when a job is accepted by the provider (a rejected photo or a refused submit does not count). */
  async record(now: number): Promise<void> {
    const list = await this.load(now);
    list.push(now);
    await this.kv.setItem(KEY, JSON.stringify(list));
  }

  async reset(): Promise<void> {
    await this.kv.removeItem(KEY);
  }
}
