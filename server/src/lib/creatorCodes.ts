import crypto from "crypto";
import prisma from "./prisma";
import { createError } from "../middleware/errorHandler";
import {
  launchReferralClaim,
  launchReferralForUser,
  launchDiscountForUse,
  noteLaunchReferralUse,
  resolveReferral,
} from "./launchReferral";
import { quotedFreeMonth } from "./referralRewards";

const MIN_CHARGE_PAISE = 100;

export type CreatorSnapshot = {
  codeId: string;
  code: string;
  creatorName: string;
  discountPercent: number;
  commissionPercent: number;
  billPaise: number;
  discountPaise: number;
  payablePaise: number;
  commissionPaise: number;
};

type CreatorRow = {
  id: string;
  code: string;
  creatorName: string;
  city: string;
  discountPercent: unknown;
  commissionPercent: unknown;
  isActive: unknown;
  expiresAt?: Date | string | null;
  allowedPlanTypes?: string | null;
};

const VALID_PLAN_TYPES = new Set(["DAY", "WEEKLY", "MONTHLY", "THREE_MONTH", "SIX_MONTH"]);

export function normalizeAllowedPlanTypes(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "ALL";
  const upper = value.trim().toUpperCase();
  if (upper === "ALL") return "ALL";
  const tokens = upper
    .split(",")
    .map((t) => t.trim())
    .filter((t) => VALID_PLAN_TYPES.has(t));
  return tokens.length > 0 ? Array.from(new Set(tokens)).join(",") : "ALL";
}

export function isCreatorCodeAllowedForPlan(
  allowedPlanTypes: string | null | undefined,
  planType: string | null | undefined
): boolean {
  const normalized = normalizeAllowedPlanTypes(allowedPlanTypes);
  if (normalized === "ALL") return true;
  if (!planType) return false;
  return normalized.split(",").includes(planType.trim().toUpperCase());
}

/** Whole numbers from MySQL integers, bigints, and decimal strings. Anything else is NaN. */
export function asCount(value: unknown): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  if (value && typeof value === "object") {
    const record = value as { toString?: () => string };
    const text = typeof record.toString === "function" ? record.toString() : "";
    if (/^-?\d+(\.0+)?$/.test(text)) return Number(text);
  }
  return Number.NaN;
}

function isActiveFlag(value: unknown): boolean {
  return value === true || value === 1 || value === 1n;
}

/** AMAN10 and AMAN10% are the same code. */
export function normalizeCreatorCode(raw: string): string {
  const compact = raw.trim().toUpperCase().replace(/\s+/g, "").replace(/[^A-Z0-9%]/g, "");
  if (!compact || compact === "%") return "";
  const withPercent = compact.endsWith("%") ? compact : `${compact}%`;
  return withPercent.slice(0, 32);
}

export function creatorCodeAliases(raw: string): string[] {
  const normalized = normalizeCreatorCode(raw);
  if (!normalized) return [];
  const without = normalized.endsWith("%") ? normalized.slice(0, -1) : normalized;
  return without && without !== normalized ? [normalized, without] : [normalized];
}

export function defaultCreatorCode(name: string, discountPercent = 10): string {
  const token = name.trim().split(/\s+/)[0] ?? "";
  const letters = token.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const pct = Number.isInteger(discountPercent) && discountPercent >= 0 && discountPercent <= 100
    ? discountPercent
    : 10;
  return `${(letters || "CREATOR").slice(0, 20)}${pct}%`;
}

export function parseCreatorPercent(
  value: unknown,
  fallback: number,
  label: string,
  max = 100
): number {
  if (value === undefined || value === null || value === "") return fallback;
  const num = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > max) {
    throw createError(`${label} must be a whole number between 0 and ${max}.`, 400, "ValidationError");
  }
  return num;
}

export function percentOfPaise(paise: number, percent: number): number {
  if (!Number.isInteger(paise) || paise < 0) return 0;
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) return 0;
  return Math.floor((paise * percent) / 100);
}

/**
 * Commission is recorded only when the stored percents match the stored paise
 * and the member actually paid something at or under the discounted bill.
 */
export function creatorLedgerAmounts(input: {
  billPaise: unknown;
  discountPaise: unknown;
  commissionPaise: unknown;
  discountPercent: unknown;
  commissionPercent: unknown;
  chargedPaise: unknown;
}): { billPaise: number; discountPaise: number; commissionPaise: number; chargedPaise: number } | null {
  const billPaise = asCount(input.billPaise);
  const discountPaise = asCount(input.discountPaise);
  const commissionPaise = asCount(input.commissionPaise);
  const discountPercent = asCount(input.discountPercent);
  const commissionPercent = asCount(input.commissionPercent);
  const chargedPaise = asCount(input.chargedPaise);
  const numbers = [billPaise, discountPaise, commissionPaise, discountPercent, commissionPercent, chargedPaise];
  if (!numbers.every((n) => Number.isInteger(n))) return null;
  if (billPaise <= 0 || chargedPaise <= 0) return null;
  if (discountPercent < 0 || discountPercent > 100 || commissionPercent < 0 || commissionPercent > 100) return null;
  if (discountPaise !== percentOfPaise(billPaise, discountPercent)) return null;
  if (commissionPaise !== percentOfPaise(billPaise, commissionPercent)) return null;
  if (chargedPaise > billPaise - discountPaise) return null;
  return { billPaise, discountPaise, commissionPaise, chargedPaise };
}

export function parseExpiresAt(input: { validDays?: unknown; expiresAt?: unknown }): Date | null | undefined {
  if (input.expiresAt === null || input.expiresAt === "") return null;
  if (typeof input.expiresAt === "string" && input.expiresAt.trim()) {
    const parsed = new Date(input.expiresAt.trim());
    if (Number.isNaN(parsed.getTime())) {
      throw createError("Enter a valid expiry date.", 400, "ValidationError");
    }
    return parsed;
  }
  if (input.validDays !== undefined && input.validDays !== null && input.validDays !== "") {
    const days = Number(String(input.validDays).trim());
    if (!Number.isInteger(days) || days < 0 || days > 3650) {
      throw createError("Expiry days must be a whole number between 0 and 3650.", 400, "ValidationError");
    }
    if (days === 0) return null;
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }
  return undefined;
}

export function isRowExpired(expiresAt: unknown): boolean {
  if (!expiresAt) return false;
  const date = expiresAt instanceof Date ? expiresAt : new Date(String(expiresAt));
  return !Number.isNaN(date.getTime()) && date.getTime() <= Date.now();
}

async function hasUserUsedCreatorCode(userId: string): Promise<boolean> {
  const used = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM creator_code_uses
    WHERE userId = ${userId} AND status = 'EARNED'
    LIMIT 1
  `.catch(() => []);
  return used.length > 0;
}

async function findCreatorRow(raw: string): Promise<CreatorRow | null> {
  const aliases = creatorCodeAliases(raw);
  if (aliases.length === 0) return null;
  const preferred = aliases[0];
  const alternate = aliases[1] ?? aliases[0];
  try {
    const rows = await prisma.$queryRaw<CreatorRow[]>`
      SELECT id, code, creatorName, city, discountPercent, commissionPercent, isActive, expiresAt, allowedPlanTypes
      FROM creator_codes
      WHERE code = ${preferred} OR code = ${alternate}
      ORDER BY CASE WHEN code = ${preferred} THEN 0 ELSE 1 END
      LIMIT 1
    `;
    return rows[0] ?? null;
  } catch (err: any) {
    if (String(err?.message || "").includes("allowedPlanTypes")) {
      const rows = await prisma.$queryRaw<CreatorRow[]>`
        SELECT id, code, creatorName, city, discountPercent, commissionPercent, isActive, expiresAt
        FROM creator_codes
        WHERE code = ${preferred} OR code = ${alternate}
        ORDER BY CASE WHEN code = ${preferred} THEN 0 ELSE 1 END
        LIMIT 1
      `;
      return rows[0] ?? null;
    }
    throw err;
  }
}

function snapshotFromRow(row: CreatorRow, billPaise: number): CreatorSnapshot {
  const discountPercent = asCount(row.discountPercent);
  const commissionPercent = asCount(row.commissionPercent);
  if (!Number.isInteger(billPaise) || billPaise <= 0) {
    throw createError("This membership has no bill to discount.", 400, "CreatorCodeInvalid");
  }
  if (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw createError("That creator code is not active.", 400, "CreatorCodeInvalid");
  }
  if (!Number.isInteger(commissionPercent) || commissionPercent < 0 || commissionPercent > 100) {
    throw createError("That creator code is not active.", 400, "CreatorCodeInvalid");
  }
  const discountPaise = percentOfPaise(billPaise, discountPercent);
  const payablePaise = billPaise - discountPaise;
  if (payablePaise < MIN_CHARGE_PAISE) {
    throw createError(
      "This code makes the payment smaller than ₹1. Remove it and pay the full membership.",
      400,
      "CreatorCodeTooSmall"
    );
  }
  return {
    codeId: row.id,
    code: row.code,
    creatorName: row.creatorName,
    discountPercent,
    commissionPercent,
    billPaise,
    discountPaise,
    payablePaise,
    commissionPaise: percentOfPaise(billPaise, commissionPercent),
  };
}

export type LaunchBillDiscount = {
  code: string;
  percent: number;
  discountPaise: number;
};

/**
 * Quotes a membership bill.
 * A saved Lucky Challenge or launch code and a creator code each come off the
 * original bill. A free referral month then comes off what is left.
 */
export async function priceMembershipWithCreator(input: {
  userId: string;
  billPaise: number;
  creatorCode?: string | null;
  planType?: string | null;
}): Promise<{
  billPaise: number;
  creator: CreatorSnapshot | null;
  launch: LaunchBillDiscount | null;
  friendNote: string | null;
  payablePaise: number;
  waiverPaise: number;
  chargePaise: number;
  freeMonthId: string | null;
}> {
  if (!Number.isInteger(input.billPaise) || input.billPaise <= 0) {
    throw createError("This membership has no bill to discount.", 400, "CreatorCodeInvalid");
  }

  const typed = (input.creatorCode ?? "").trim();
  let creator: CreatorSnapshot | null = null;
  let friendNote: string | null = null;
  if (typed) {
    const row = await findCreatorRow(typed);
    if (row) {
      if (!isActiveFlag(row.isActive)) {
        throw createError("That creator code is not active.", 400, "CreatorCodeInvalid");
      }
      if (isRowExpired(row.expiresAt)) {
        throw createError("That creator code has expired.", 400, "CreatorCodeExpired");
      }
      if (!isCreatorCodeAllowedForPlan(row.allowedPlanTypes, input.planType)) {
        throw createError("This offer code is not valid for the selected plan.", 400, "CreatorCodePlanMismatch");
      }
      if (await hasUserUsedCreatorCode(input.userId)) {
        throw createError("Offer codes can only be used once per account.", 400, "CreatorCodeAlreadyUsed");
      }
      creator = snapshotFromRow(row, input.billPaise);
    } else {
      const resolved = await resolveReferral(typed);
      if (resolved.kind === "launch") {
        const existing = await launchReferralClaim(input.userId);
        if (existing && existing.code !== resolved.code) {
          throw createError("A different offer code is already saved on this account.", 400, "OfferCodeUsed");
        }
        if (existing?.redeemed) {
          throw createError("That offer code was already used on a membership.", 400, "OfferCodeUsed");
        }
        if (!existing) {
          const noted = await noteLaunchReferralUse(input.userId, resolved.code, resolved.percentTenths);
          if (noted !== "ok") {
            const saved = await launchReferralClaim(input.userId);
            if (!saved || saved.redeemed || saved.code !== resolved.code) {
              throw createError("A different offer code is already saved on this account.", 400, "OfferCodeUsed");
            }
          }
        }
      } else if (resolved.kind === "friend") {
        if (resolved.userId === input.userId) {
          throw createError("You can't use your own referral code.", 400, "InvalidCode");
        }
        const me = await prisma.user.findUnique({
          where: { id: input.userId },
          select: { referredByUserId: true },
        });
        if (me?.referredByUserId && me.referredByUserId !== resolved.userId) {
          throw createError("A referral is already saved on this account.", 400, "InvalidCode");
        }
        if (me && !me.referredByUserId) {
          await prisma.user.update({
            where: { id: input.userId },
            data: { referredByUserId: resolved.userId },
          });
        }
        friendNote = "That invite code is saved. It does not cut this bill. Your friend gets the reward after your first visit.";
      } else {
        throw createError("Check the code and try again.", 400, "CreatorCodeInvalid");
      }
    }
  }

  const isMultiMonth =
    input.planType === "THREE_MONTH" || input.planType === "SIX_MONTH";
  const savedLaunch = isMultiMonth ? null : await launchReferralForUser(input.userId);
  const launchDiscountPaise = launchDiscountForUse(savedLaunch, input.billPaise);
  const launch: LaunchBillDiscount | null = savedLaunch && launchDiscountPaise > 0
    ? { code: savedLaunch.code, percent: savedLaunch.percent, discountPaise: launchDiscountPaise }
    : null;
  const afterCodes = Math.max(0, input.billPaise - launchDiscountPaise - (creator?.discountPaise ?? 0));
  const offer = await quotedFreeMonth(input.userId, afterCodes);
  if (offer.chargePaise > 0 && offer.chargePaise < MIN_CHARGE_PAISE) {
    throw createError(
      "This code makes the payment smaller than ₹1. Remove it and pay the full membership.",
      400,
      "CreatorCodeTooSmall"
    );
  }
  return {
    billPaise: input.billPaise,
    creator,
    launch,
    friendNote,
    payablePaise: afterCodes,
    ...offer,
  };
}

type SqlClient = {
  $executeRaw: typeof prisma.$executeRaw;
};

/** One earned row per Pine Labs order. A repeat fulfillment does not add a second commission. */
export async function recordCreatorEarning(
  db: SqlClient,
  input: {
    codeId: string;
    userId: string;
    gatewayOrderId: string;
    billPaise: number;
    discountPaise: number;
    chargedPaise: number;
    commissionPaise: number;
  }
): Promise<void> {
  await db.$executeRaw`
    INSERT INTO creator_code_uses
      (id, codeId, userId, gatewayOrderId, billPaise, discountPaise, chargedPaise, commissionPaise, status)
    VALUES
      (
        ${crypto.randomUUID()},
        ${input.codeId},
        ${input.userId},
        ${input.gatewayOrderId},
        ${input.billPaise},
        ${input.discountPaise},
        ${input.chargedPaise},
        ${input.commissionPaise},
        'EARNED'
      )
    ON DUPLICATE KEY UPDATE status = 'EARNED'
  `;
}

export async function createCreatorCode(input: {
  name: string;
  code?: string | null;
  city?: string | null;
  discountPercent?: unknown;
  commissionPercent?: unknown;
  validDays?: unknown;
  expiresAt?: unknown;
  allowedPlanTypes?: unknown;
}) {
  const creatorName = input.name.trim().slice(0, 80);
  if (!creatorName) throw createError("A creator name is required.", 400, "ValidationError");
  const city = (input.city?.trim() || "Udaipur").slice(0, 80);
  const discountPercent = parseCreatorPercent(input.discountPercent, 10, "Member discount %", 95);
  const commissionPercent = parseCreatorPercent(input.commissionPercent, 5, "Creator commission %", 100);
  const expiresAt = parseExpiresAt({ validDays: input.validDays, expiresAt: input.expiresAt }) ?? null;
  const allowedPlanTypes = normalizeAllowedPlanTypes(input.allowedPlanTypes);
  const code = normalizeCreatorCode(
    input.code?.trim() ? input.code : defaultCreatorCode(creatorName, discountPercent)
  );
  if (!code) throw createError("Enter a creator code.", 400, "ValidationError");
  const existing = await findCreatorRow(code);
  if (existing) throw createError("That creator code already exists.", 409, "CreatorCodeTaken");
  const id = crypto.randomUUID();
  try {
    await prisma.$executeRaw`
      INSERT INTO creator_codes
        (id, code, creatorName, city, discountPercent, commissionPercent, isActive, expiresAt, allowedPlanTypes, createdAt, updatedAt)
      VALUES
        (${id}, ${code}, ${creatorName}, ${city}, ${discountPercent}, ${commissionPercent}, 1, ${expiresAt}, ${allowedPlanTypes}, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))
    `;
  } catch (err) {
    if (/duplicate/i.test(String((err as { message?: string })?.message ?? ""))) {
      throw createError("That creator code already exists.", 409, "CreatorCodeTaken");
    }
    throw err;
  }
  return {
    id,
    code,
    creatorName,
    city,
    discountPercent,
    commissionPercent,
    isActive: true,
    expiresAt: expiresAt ? expiresAt.toISOString() : null,
    allowedPlanTypes,
  };
}

export async function setCreatorActive(id: string, isActive: boolean): Promise<void> {
  const updated = await prisma.$executeRaw`
    UPDATE creator_codes
    SET isActive = ${isActive ? 1 : 0}, updatedAt = CURRENT_TIMESTAMP(3)
    WHERE id = ${id}
  `;
  if (asCount(updated) < 1) throw createError("Creator code not found.", 404, "NotFound");
}

export async function updateCreatorCode(
  id: string,
  input: {
    name?: string | null;
    code?: string | null;
    city?: string | null;
    discountPercent?: unknown;
    commissionPercent?: unknown;
    isActive?: unknown;
    validDays?: unknown;
    expiresAt?: unknown;
  }
) {
  const rows = await prisma.$queryRaw<CreatorRow[]>`
    SELECT id, code, creatorName, city, discountPercent, commissionPercent, isActive, expiresAt
    FROM creator_codes
    WHERE id = ${id}
    LIMIT 1
  `;
  const existing = rows[0];
  if (!existing) throw createError("Creator code not found.", 404, "NotFound");

  const nextName = input.name !== undefined ? String(input.name ?? "").trim().slice(0, 80) : existing.creatorName;
  if (!nextName) throw createError("A creator name is required.", 400, "ValidationError");
  const nextCity = input.city !== undefined ? (String(input.city ?? "").trim() || "Udaipur").slice(0, 80) : existing.city;
  const currentDiscount = Math.max(0, Math.min(95, asCount(existing.discountPercent) || 0));
  const currentCommission = Math.max(0, Math.min(100, asCount(existing.commissionPercent) || 0));
  const nextDiscount = input.discountPercent !== undefined
    ? parseCreatorPercent(input.discountPercent, currentDiscount, "Member discount %", 95)
    : currentDiscount;
  const nextCommission = input.commissionPercent !== undefined
    ? parseCreatorPercent(input.commissionPercent, currentCommission, "Creator commission %", 100)
    : currentCommission;
  const nextIsActive = typeof input.isActive === "boolean" ? input.isActive : isActiveFlag(existing.isActive);
  const parsedExpiry = parseExpiresAt({ validDays: input.validDays, expiresAt: input.expiresAt });
  const existingExpiry = existing.expiresAt ? new Date(existing.expiresAt as string) : null;
  const nextExpiresAt = parsedExpiry !== undefined ? parsedExpiry : existingExpiry;

  let nextCode = existing.code;
  if (input.code !== undefined) {
    const trimmed = String(input.code ?? "").trim();
    const candidate = normalizeCreatorCode(trimmed || defaultCreatorCode(nextName, nextDiscount));
    if (!candidate) throw createError("Enter a creator code.", 400, "ValidationError");
    const conflict = await findCreatorRow(candidate);
    if (conflict && conflict.id !== existing.id) {
      throw createError("That creator code already exists.", 409, "CreatorCodeTaken");
    }
    nextCode = candidate;
  }

  try {
    await prisma.$executeRaw`
      UPDATE creator_codes
      SET creatorName = ${nextName},
          code = ${nextCode},
          city = ${nextCity},
          discountPercent = ${nextDiscount},
          commissionPercent = ${nextCommission},
          isActive = ${nextIsActive ? 1 : 0},
          expiresAt = ${nextExpiresAt},
          updatedAt = CURRENT_TIMESTAMP(3)
      WHERE id = ${id}
    `;
  } catch (err) {
    if (/duplicate/i.test(String((err as { message?: string })?.message ?? ""))) {
      throw createError("That creator code already exists.", 409, "CreatorCodeTaken");
    }
    throw err;
  }

  return {
    id: existing.id,
    code: nextCode,
    creatorName: nextName,
    city: nextCity,
    discountPercent: nextDiscount,
    commissionPercent: nextCommission,
    isActive: nextIsActive,
    expiresAt: nextExpiresAt ? nextExpiresAt.toISOString() : null,
  };
}

export async function deleteCreatorCode(id: string): Promise<{ code: string }> {
  const rows = await prisma.$queryRaw<CreatorRow[]>`
    SELECT id, code, creatorName, city, discountPercent, commissionPercent, isActive, expiresAt
    FROM creator_codes
    WHERE id = ${id}
    LIMIT 1
  `;
  const existing = rows[0];
  if (!existing) throw createError("Creator code not found.", 404, "NotFound");

  const used = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM creator_code_uses WHERE codeId = ${id} LIMIT 1
  `.catch(() => []);
  if (used.length > 0) {
    throw createError(
      "This code already has confirmed payments. Pause or expire it instead to preserve commission history.",
      400,
      "CreatorCodeHasUses"
    );
  }

  await prisma.$executeRaw`
    DELETE FROM creator_codes WHERE id = ${id}
  `;
  return { code: existing.code };
}

function earnedAtIso(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

type UseRow = {
  id: string;
  codeId: string;
  billPaise: unknown;
  discountPaise: unknown;
  chargedPaise: unknown;
  commissionPaise: unknown;
  status: string;
  createdAt: Date;
  memberName: string | null;
  memberPhone: string | null;
};

const CREATOR_TABLES = [
  `CREATE TABLE IF NOT EXISTS \`creator_codes\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`code\` VARCHAR(32) NOT NULL,
    \`creatorName\` VARCHAR(80) NOT NULL,
    \`city\` VARCHAR(80) NOT NULL DEFAULT 'Udaipur',
    \`discountPercent\` INTEGER NOT NULL DEFAULT 10,
    \`commissionPercent\` INTEGER NOT NULL DEFAULT 5,
    \`isActive\` TINYINT(1) NOT NULL DEFAULT 1,
    \`expiresAt\` DATETIME(3) NULL,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`creator_codes_code_key\` (\`code\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  "ALTER TABLE `creator_codes` ADD COLUMN `expiresAt` DATETIME(3) NULL",
  "ALTER TABLE `creator_codes` ADD COLUMN `allowedPlanTypes` VARCHAR(120) NOT NULL DEFAULT 'ALL'",
  `CREATE TABLE IF NOT EXISTS \`creator_code_uses\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`codeId\` VARCHAR(191) NOT NULL,
    \`userId\` VARCHAR(191) NOT NULL,
    \`gatewayOrderId\` VARCHAR(191) NOT NULL,
    \`billPaise\` INTEGER NOT NULL,
    \`discountPaise\` INTEGER NOT NULL,
    \`chargedPaise\` INTEGER NOT NULL,
    \`commissionPaise\` INTEGER NOT NULL,
    \`status\` VARCHAR(16) NOT NULL DEFAULT 'EARNED',
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`creator_code_uses_gatewayOrderId_key\` (\`gatewayOrderId\`),
    KEY \`creator_code_uses_codeId\` (\`codeId\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
];

/** Creates only the creator tables. The full schema migration is too slow to run inside this page request. */
export async function ensureCreatorTables(): Promise<void> {
  for (const sql of CREATOR_TABLES) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (err) {
      const message = String((err as { message?: string })?.message ?? "");
      if (/duplicate|exists|check that column/i.test(message)) continue;
      console.error("[creators] table setup", message.slice(0, 240));
    }
  }
}

async function loadCreatorCodeRows(): Promise<CreatorRow[]> {
  try {
    return await prisma.$queryRaw<CreatorRow[]>`
      SELECT id, code, creatorName, city, discountPercent, commissionPercent, isActive, expiresAt, allowedPlanTypes
      FROM \`creator_codes\`
      ORDER BY createdAt DESC
    `;
  } catch {
    return await prisma.$queryRaw<CreatorRow[]>`
      SELECT id, code, creatorName, city, discountPercent, commissionPercent, isActive
      FROM \`creator_codes\`
      ORDER BY createdAt DESC
    `;
  }
}

async function queryRows<T>(run: () => Promise<T[]>, fallback: T[] = []): Promise<T[]> {
  try {
    return await run();
  } catch (err) {
    console.error("[creators]", err);
    return fallback;
  }
}

export function presentCreatorAdminRow(
  code: CreatorRow,
  uses: UseRow[],
  legacyUses: number
) {
  const earned = uses.filter((row) => row.codeId === code.id && row.status === "EARNED");
  const sum = (pick: (row: UseRow) => unknown) => earned.reduce((total, row) => total + (asCount(pick(row)) || 0), 0);
  return {
    id: code.id,
    code: code.code,
    creatorName: code.creatorName,
    city: code.city,
    discountPercent: asCount(code.discountPercent) || 0,
    commissionPercent: asCount(code.commissionPercent) || 0,
    isActive: isActiveFlag(code.isActive),
    expiresAt: code.expiresAt ? earnedAtIso(code.expiresAt) : null,
    allowedPlanTypes: normalizeAllowedPlanTypes(code.allowedPlanTypes),
    isExpired: isRowExpired(code.expiresAt),
    paidUses: earned.length,
    billPaise: sum((row) => row.billPaise),
    discountPaise: sum((row) => row.discountPaise),
    chargedPaise: sum((row) => row.chargedPaise),
    commissionPaise: sum((row) => row.commissionPaise),
    legacyUses,
    legacyNote:
      legacyUses > 0
        ? `${legacyUses} older coupon use${legacyUses === 1 ? "" : "s"} were counted before bills were saved. Those are not included in the commission total.`
        : null,
    uses: earned.map((row) => ({
      id: row.id,
      memberName: row.memberName || "Member",
      memberPhone: row.memberPhone || "",
      createdAt: earnedAtIso(row.createdAt),
      billPaise: asCount(row.billPaise) || 0,
      discountPaise: asCount(row.discountPaise) || 0,
      chargedPaise: asCount(row.chargedPaise) || 0,
      commissionPaise: asCount(row.commissionPaise) || 0,
      status: row.status,
    })),
  };
}

/** Admin ledger. Older marketing-coupon counters are listed beside a creator and are not added into commission. */
export async function listCreatorsForAdmin() {
  let codes: CreatorRow[];
  try {
    codes = await loadCreatorCodeRows();
  } catch (err) {
    console.error("[creators] list", err);
    await ensureCreatorTables();
    codes = await loadCreatorCodeRows();
  }
  const uses = await queryRows<UseRow>(() => prisma.$queryRaw<UseRow[]>`
    SELECT u.id, u.codeId, u.billPaise, u.discountPaise, u.chargedPaise, u.commissionPaise,
           u.status, u.createdAt, usr.name AS memberName, usr.phone AS memberPhone
    FROM \`creator_code_uses\` u
    LEFT JOIN \`users\` usr ON usr.id = u.userId
    ORDER BY u.createdAt DESC
  `);
  const coupons = await queryRows<{ code: string; usageCount: unknown }>(
    () => prisma.$queryRaw<Array<{ code: string; usageCount: unknown }>>`
      SELECT code, usageCount FROM \`marketing_coupons\`
    `
  );

  const legacyByKey = new Map<string, number>();
  for (const coupon of coupons) {
    const key = normalizeCreatorCode(coupon.code).replace(/%$/, "");
    if (!key) continue;
    legacyByKey.set(key, (legacyByKey.get(key) ?? 0) + Math.max(0, asCount(coupon.usageCount) || 0));
  }

  return codes.map((code) =>
    presentCreatorAdminRow(
      code,
      uses,
      legacyByKey.get(normalizeCreatorCode(code.code).replace(/%$/, "")) ?? 0
    )
  );
}
