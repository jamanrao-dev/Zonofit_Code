import { Router, Request, Response } from "express";
import { body, validationResult } from "express-validator";
import { v4 as uuidv4 } from "uuid";
import prisma from "../lib/prisma";
import { bookingDiscountCredits, isCancellationTooLate } from "../lib/couponMath";
import { bookingMatchesSlot, currentSlotWindow, readStoredSlots, slotKey, slotsForDay, visitPayoutInr } from "../lib/gymCommercial";
import { decrementCredits } from "../lib/wallet";
import {
  completedFromRemaining,
  creditCancelRefund,
  isPrimaryVisitBooking,
  resolveRequestedGymKey,
  restorePrimaryVisit,
} from "../lib/visitMath";
import { requireAuth } from "../middleware/auth";
import { sendPushNotification } from "../services/notifications";
import { isBookingSlotPast, kolkataDateKey, kolkataDayBounds } from "../lib/bookingTime";
import { createError } from "../middleware/errorHandler";
import { cancellationChargePreview } from "../lib/taxDocuments";
import { createPluralOrder, isPluralConfigured } from "../services/plural";
import { settleReferralVisitIfNeeded } from "../lib/referralRewards";
import { rolloverPendingRenewalIfDue, rolloverPendingRenewalInTx } from "../services/membershipActivate";

const router = Router();

// ─── POST /api/bookings ───────────────────────────────────────────────────────
/**
 * Create a new gym visit booking.
 * This is a TRUST BOUNDARY — credits are deducted atomically in a DB transaction.
 * The client must never deduct credits locally.
 *
 * Flow:
 * 1. Validate request
 * 2. Check membership is active
 * 3. Check credit balance ≥ gym's creditCost
 * 4. Check slot availability for that date
 * 5. Atomically: deduct credits + create booking + create check-in pass + log transaction
 * 6. Return booking with passCode for QR display
 */

export function getGymPrefix(gymName?: string | null): string {
  if (!gymName) return "ZF";
  const words = gymName.trim().replace(/[^a-zA-Z\s]/g, "").split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  if (words.length === 1 && words[0].length >= 2) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return "ZF";
}
router.post(
  "/",
  requireAuth,
  [
    body("gymId").isString().notEmpty().withMessage("Valid gym ID required."),
    body("visitDate").isISO8601().withMessage("Valid visit date required (ISO 8601)."),
    body("timeSlot").isString().notEmpty().withMessage("Time slot required."),
  ],
  async (req: Request, res: Response): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ error: "ValidationError", details: errors.array() });
      return;
    }

    const { gymId, visitDate, timeSlot, couponCode } = req.body as {
      gymId: string;
      visitDate: string;
      timeSlot: string;
      couponCode?: string;
    };

    const {
      dateKey: visitDateKey,
      noon: visitDateObj,
      start: visitDateStart,
      end: visitDateEnd,
    } = kolkataDayBounds(visitDate);
    const { dateKey: todayDateKey } = kolkataDayBounds();
    if (visitDateKey < todayDateKey) {
      res.status(400).json({ error: "PastDate", message: "Cannot book a workout on a past date." });
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      await rolloverPendingRenewalInTx(tx, req.dbUserId!).catch(() => {});

      // 1. Verify user has an active, unexpired membership before resolving the target gym
      const membership = await tx.membership.findUnique({
        where: { userId: req.dbUserId! },
      });
      if (!membership || membership.status !== "ACTIVE" || membership.endDate < new Date()) {
        throw createError(
          "An active ZonoFit membership is required to book a visit.",
          403,
          "ActiveMembershipRequired"
        );
      }
      if ((membership as any).gymApprovalStatus === "PENDING") {
        throw createError(
          "Your gym is still confirming your details. Booking opens right after they approve you.",
          403,
          "GymApprovalPending"
        );
      }

      // 2. Get gym strictly by requested ID (or user's own active Primary Gym if legacy placeholder)
      const targetGymKey = resolveRequestedGymKey(gymId, membership.primaryGymId);
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const gymSelect = {
        id: true,
        name: true,
        city: true,
        monthlyPrice: true,
        creditCost: true,
        payoutModel: true,
        payoutCommissionRate: true,
        payoutFixedPerVisit: true,
        totalSlots: true,
        cappingMode: true,
        maxDailyVisits: true,
        maxSlotVisits: true,
        slotsJson: true,
        weekendHours: true,
      } as const;
      const gym = !targetGymKey
        ? null
        : (UUID_RE.test(targetGymKey)
          ? await tx.gym.findFirst({
              where: { id: targetGymKey, isActive: true },
              select: gymSelect,
            })
          : null) || (await tx.gym.findFirst({
              where: {
                isActive: true,
                OR: [{ customGymId: targetGymKey }, { name: targetGymKey }],
              },
              select: gymSelect,
            }));

      if (!gym) throw createError("Gym not found or unavailable.", 404, "GymNotFound");
      const daySchedule = slotsForDay(gym.slotsJson, visitDateObj, gym.weekendHours);
      if (daySchedule.closed) {
        throw createError("This gym is closed on the selected day. Please choose another date.", 400, "GymClosed");
      }
      if (daySchedule.slots.length > 0) {
        const matchedSlot = daySchedule.slots.find((slot) => bookingMatchesSlot(timeSlot, slot));
        if (!matchedSlot || !matchedSlot.isEnabled) {
          throw createError("This time slot is not available on the selected day.", 400, "SlotClosed");
        }
      }
      const storedTimeSlot = currentSlotWindow(timeSlot, gym.slotsJson);
      if (visitDateKey === todayDateKey && isBookingSlotPast(visitDateObj, storedTimeSlot)) {
        throw createError("This time slot has already passed for today. Please choose an upcoming slot.", 400, "SlotPassed");
      }

      // 3. Apply coupon if provided
      let finalCreditCost = gym.creditCost;
      let appliedCouponId = null;

      if (couponCode) {
        const coupon = await tx.marketingCoupon.findUnique({
          where: { code: couponCode.toUpperCase() }
        });

        if (!coupon) throw createError("Invalid coupon code", 404, "InvalidCoupon");
        if (!coupon.isActive) throw createError("Coupon is no longer active", 400, "InvalidCoupon");
        if (coupon.expiryDate && new Date(coupon.expiryDate) < new Date()) throw createError("Coupon expired", 400, "InvalidCoupon");
        if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) throw createError("Coupon usage limit reached", 400, "InvalidCoupon");
        const discountCredits = bookingDiscountCredits(
          coupon.discountType,
          coupon.discountValue,
          finalCreditCost,
        );
        if (discountCredits === null) {
          throw createError("This coupon cannot be used for a gym visit.", 400, "InvalidCoupon");
        }
        if (discountCredits <= 0) {
          throw createError("This coupon does not reduce the visit cost.", 400, "InvalidCoupon");
        }
        finalCreditCost = Math.max(0, finalCreditCost - discountCredits);
        appliedCouponId = coupon.id;
      }

      // 4. Mandatory primary-gym visits only apply at the user's primary gym. Other gyms always use credits.
      const isPrimaryGymBooking = Boolean(membership.primaryGymId && membership.primaryGymId === gym.id);
      const isPlanVisit = isPrimaryGymBooking && membership.primaryGymVisits > 0;
      const paysHostingGym = false;

      let wallet = await tx.creditWallet.findUnique({
        where: { userId: req.dbUserId! },
      });
      if (!wallet) {
        wallet = await tx.creditWallet.create({
          data: {
            userId: req.dbUserId!,
            balance: 0,
            nonConvertibleCashBalanceInPaise: 0,
            convertibleCashBalanceInPaise: 0,
          },
        });
      }
      if (!isPlanVisit && wallet.balance < finalCreditCost) {
        throw createError(
          `Insufficient credits. You need ${finalCreditCost} credits to book this visit, but you have ${wallet.balance}.`,
          400,
          "InsufficientCredits"
        );
      }

      // 4. Check for duplicate booking (same user, same gym, same date)
      const existingBooking = await tx.booking.findFirst({
        where: {
          userId: req.dbUserId!,
          gymId: gym.id,
          visitDate: { gte: visitDateStart, lte: visitDateEnd },
          status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN"] },
        },
      });
      if (existingBooking) {
        throw createError(
          "You already have a booking at this gym for this date.",
          409,
          "DuplicateBooking"
        );
      }

      // 5. One cap is active. Daily total and per-slot never apply together.
      if (gym.cappingMode === "PER_SLOT") {
        if (!timeSlot || typeof timeSlot !== "string" || !timeSlot.trim()) {
          throw createError("Choose a time slot.", 400, "SlotRequired");
        }
        const savedSlots = readStoredSlots(gym.slotsJson);
        const namedSlot = savedSlots.find((slot) => bookingMatchesSlot(timeSlot, slot));
        if (namedSlot && !namedSlot.isEnabled) {
          throw createError("That time slot is closed.", 409, "SlotClosed");
        }
        const slotCap = namedSlot?.capacity && namedSlot.capacity > 0
          ? namedSlot.capacity
          : (gym.maxSlotVisits ?? 5);
        const daySlotBookings = await tx.booking.findMany({
          where: {
            gymId: gym.id,
            visitDate: { gte: visitDateStart, lte: visitDateEnd },
            status: { in: ["CONFIRMED", "CHECKED_IN", "COMPLETED"] },
          },
          select: { timeSlot: true },
        });
        const slotBooked = daySlotBookings.filter((booking) => (
          namedSlot
            ? bookingMatchesSlot(booking.timeSlot, namedSlot)
            : slotKey(booking.timeSlot) === slotKey(timeSlot)
        )).length;
        if (slotBooked >= slotCap) {
          throw createError("That time slot is full.", 409, "NoSlotsAvailable");
        }
      } else {
        const dayCap = gym.maxDailyVisits ?? gym.totalSlots;
        const bookedCount = await tx.booking.count({
          where: {
            gymId: gym.id,
            visitDate: { gte: visitDateStart, lte: visitDateEnd },
            status: { in: ["CONFIRMED", "CHECKED_IN", "COMPLETED"] },
          },
        });
        if (bookedCount >= dayCap) {
          throw createError("This gym has reached its ZonoFit visits for the day.", 409, "NoSlotsAvailable");
        }
      }

      // 7. Atomically deduct credits (or primary visits)
      let updatedWallet = wallet;
      let primaryRemainingAfter: number | null = null;
      if (isPlanVisit) {
        const claimed = await tx.membership.updateMany({
          where: {
            id: membership.id,
            status: "ACTIVE",
            primaryGymVisits: { gt: 0 },
          },
          data: { primaryGymVisits: { decrement: 1 } },
        });
        if (claimed.count !== 1) {
          throw createError("No compulsory visits remaining.", 400, "NoVisitsRemaining");
        }
        const fresh = await tx.membership.findUnique({ where: { id: membership.id } });
        if (!fresh) throw createError("Membership not found.", 404, "MembershipNotFound");
        primaryRemainingAfter = Math.max(0, fresh.primaryGymVisits);
        await tx.membership.update({
          where: { id: membership.id },
          data: {
            completedVisits: completedFromRemaining(
              fresh.primaryGymVisits,
              fresh.mandatoryVisits,
              fresh.cycleNumber,
            ),
          },
        });
        if (paysHostingGym) await recordExtraVisitPayout(tx, gym);
      } else {
        updatedWallet = await decrementCredits(tx, req.dbUserId!, finalCreditCost);
        await recordExtraVisitPayout(tx, gym);
      }

      // 8. Compute gym sequential token number
      const lastBookingAtGym = await tx.booking.findFirst({
        where: { gymId: gym.id },
        orderBy: { createdAt: "desc" },
        select: { tokenNumber: true },
      });
      const tokenNumber = (lastBookingAtGym?.tokenNumber || 0) + 1;

      // Create the booking with tokenNumber
      const passCode = uuidv4();
      const booking = await tx.booking.create({
        data: {
          userId: req.dbUserId!,
          gymId: gym.id,
          visitDate: visitDateObj,
          timeSlot: storedTimeSlot,
          status: "CONFIRMED",
          creditsDeducted: isPlanVisit ? 0 : finalCreditCost,
          passCode,
          tokenNumber,
        },
      });

      // 9. Mark coupon as used if applied
      if (appliedCouponId && !isPlanVisit) {
        await tx.marketingCoupon.update({
          where: { id: appliedCouponId },
          data: { usageCount: { increment: 1 } }
        });
      }

      // 8. Create the check-in record with QR verification code
      // In prod: hash the passCode before storing
      // The QR shown in the app encodes: bookingId + passCode + timestamp
      const checkInExpiresAt = new Date(visitDateEnd);

      await tx.checkIn.create({
        data: {
          bookingId: booking.id,
          method: "QR",
          verificationCode: passCode, // TODO: hash in production
          status: "PENDING",
          expiresAt: checkInExpiresAt,
        },
      });

      // 11. Log the credit transaction
      const formattedVisitDate = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(visitDateObj);
      await tx.creditTransaction.create({
        data: {
          userId: req.dbUserId!,
          walletId: wallet.id,
          type: "VISIT_SPEND",
          amount: isPlanVisit ? 0 : -finalCreditCost,
          balanceAfter: updatedWallet.balance,
          description: isPlanVisit
            ? `Plan visit booked at ${gym.name} (Cost: 0 credits). Remaining: ${primaryRemainingAfter ?? Math.max(0, membership.primaryGymVisits - 1)}${paysHostingGym ? " Partner payout recorded." : ""}`
            : `Visit booked at ${gym.name} on ${formattedVisitDate}`,
          bookingId: booking.id,
        },
      });

      return { booking, updatedWallet, gymName: gym.name };
    });

    // Send push notification asynchronously
    sendPushNotification(
      req.dbUserId!,
      "Booking confirmed",
      `Your workout at ${result.gymName} on ${visitDate} at ${result.booking.timeSlot} is confirmed!`
    ).catch(e => console.error(e));

    res.status(201).json({
      booking: {
        id: result.booking.id,
        gymId: result.booking.gymId,
        gymName: result.gymName,
        visitDate: result.booking.visitDate,
        timeSlot: result.booking.timeSlot,
        status: result.booking.status,
        creditsDeducted: result.booking.creditsDeducted,
        passCode: result.booking.passCode, // Used to generate QR in the app
      },
      newCreditBalance: result.updatedWallet.balance,
      message: `Visit booked at ${result.gymName}. Show your QR pass at the gym.`,
    });
  }
);

// ─── GET /api/bookings ────────────────────────────────────────────────────────
/**
 * List the authenticated user's bookings.
 * Supports filtering by status and date range.
 */
// ─── GET /api/bookings ────────────────────────────────────────────────────────
/**
 * List the authenticated user's bookings.
 * Supports filtering by status and date range.
 */
router.get(
  "/",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const { status, upcoming } = req.query;
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;

    // Auto-reconcile past bookings: verified check-ins complete, auto-gyms complete, unverified ones become NO_SHOW / EXPIRED
    try {
      const activeCandidateBookings = await prisma.booking.findMany({
        where: {
          userId: req.dbUserId!,
          status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN"] },
        },
        select: {
          id: true,
          visitDate: true,
          timeSlot: true,
          status: true,
          gym: { select: { requiresVerification: true, slotsJson: true } },
        },
      });

      const passedBookings = activeCandidateBookings.filter((b) =>
        isBookingSlotPast(b.visitDate, currentSlotWindow(b.timeSlot, b.gym?.slotsJson))
      );
      const checkedInPassedIds = passedBookings.filter((b) => b.status === "CHECKED_IN").map((b) => b.id);
      
      // If gym does not require verification (requiresVerification === false), uncancelled bookings automatically complete
      const autoPassedIds = passedBookings
        .filter((b) => b.gym?.requiresVerification === false && (b.status === "PENDING" || b.status === "CONFIRMED"))
        .map((b) => b.id);

      // Only gyms that require verification turn unverified bookings into NO_SHOW
      const unverifiedPassedIds = passedBookings
        .filter((b) => b.gym?.requiresVerification !== false && (b.status === "PENDING" || b.status === "CONFIRMED"))
        .map((b) => b.id);

      const allCompletedPassedIds = [...checkedInPassedIds, ...autoPassedIds];
      if (allCompletedPassedIds.length > 0) {
        await prisma.booking.updateMany({
          where: { id: { in: allCompletedPassedIds } },
          data: { status: "COMPLETED" },
        });
        if (autoPassedIds.length > 0) {
          await prisma.checkIn.updateMany({
            where: { bookingId: { in: autoPassedIds } },
            data: { status: "VERIFIED", verifiedAt: new Date() },
          });
          await settleReferralVisitIfNeeded(req.dbUserId!);
        }
      }

      if (unverifiedPassedIds.length > 0) {
        await prisma.booking.updateMany({
          where: { id: { in: unverifiedPassedIds } },
          data: { status: "NO_SHOW" },
        });
        await prisma.checkIn.updateMany({
          where: { bookingId: { in: unverifiedPassedIds }, status: "PENDING" },
          data: { status: "EXPIRED" },
        });
      }
    } catch {
      // Non-blocking auto-reconciliation
    }

    const where: Record<string, unknown> = {
      userId: req.dbUserId!,
      ...(status && { status }),
      ...(upcoming === "true" && { visitDate: { gte: kolkataDayBounds().start } }),
    };

    const [bookings, total] = await prisma.$transaction([
      prisma.booking.findMany({
        where,
        orderBy: { visitDate: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          gym: {
            select: {
              id: true,
              name: true,
              address: true,
              city: true,
              imageUrls: true,
              requiresVerification: true,
              slotsJson: true,
            },
          },
          checkIn: {
            select: { status: true, verifiedAt: true, method: true },
          },
        },
      }),
      prisma.booking.count({ where }),
    ]);

    res.json({
      bookings: bookings.map((b) => {
        const gymRecord = b.gym as (typeof b.gym & { slotsJson?: string | null }) | null;
        const slotsJson = gymRecord?.slotsJson;
        const gym = gymRecord
          ? (({ slotsJson: _slots, ...rest }) => rest)(gymRecord)
          : gymRecord;
        return {
          ...b,
          timeSlot: currentSlotWindow(b.timeSlot, slotsJson),
          gym,
          tokenNumber: b.tokenNumber || ((parseInt(b.id.replace(/\D/g, "").slice(-3) || "1", 10) % 999) + 1),
          gymPrefix: getGymPrefix(b.gym?.name),
        };
      }),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  }
);

// ─── GET /api/bookings/today ──────────────────────────────────────────────────
/**
 * Returns today's active booking (if any) for the Home screen "Today" section.
 */
router.get(
  "/today",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const { start: todayStart, end: todayEnd } = kolkataDayBounds();

    // Auto-complete passed bookings for today
    try {
      const todayActive = await prisma.booking.findMany({
        where: {
          userId: req.dbUserId!,
          visitDate: { gte: todayStart, lte: todayEnd },
          status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN"] },
        },
        select: {
          id: true,
          visitDate: true,
          timeSlot: true,
          status: true,
          gym: { select: { requiresVerification: true, slotsJson: true } },
        },
      });

      const passedToday = todayActive.filter((b) =>
        isBookingSlotPast(b.visitDate, currentSlotWindow(b.timeSlot, b.gym?.slotsJson))
      );
      const checkedInPassedIds = passedToday.filter((b) => b.status === "CHECKED_IN").map((b) => b.id);
      
      const autoPassedIds = passedToday
        .filter((b) => b.gym?.requiresVerification === false && (b.status === "PENDING" || b.status === "CONFIRMED"))
        .map((b) => b.id);

      const unverifiedPassedIds = passedToday
        .filter((b) => b.gym?.requiresVerification !== false && (b.status === "PENDING" || b.status === "CONFIRMED"))
        .map((b) => b.id);

      const allCompletedPassedIds = [...checkedInPassedIds, ...autoPassedIds];
      if (allCompletedPassedIds.length > 0) {
        await prisma.booking.updateMany({
          where: { id: { in: allCompletedPassedIds } },
          data: { status: "COMPLETED" },
        });
        if (autoPassedIds.length > 0) {
          await prisma.checkIn.updateMany({
            where: { bookingId: { in: autoPassedIds } },
            data: { status: "VERIFIED", verifiedAt: new Date() },
          });
          await settleReferralVisitIfNeeded(req.dbUserId!);
        }
      }

      if (unverifiedPassedIds.length > 0) {
        await prisma.booking.updateMany({
          where: { id: { in: unverifiedPassedIds } },
          data: { status: "NO_SHOW" },
        });
        await prisma.checkIn.updateMany({
          where: { bookingId: { in: unverifiedPassedIds }, status: "PENDING" },
          data: { status: "EXPIRED" },
        });
      }
    } catch {
      // Non-blocking auto-reconciliation
    }

    const booking = await prisma.booking.findFirst({
      where: {
        userId: req.dbUserId!,
        visitDate: { gte: todayStart, lte: todayEnd },
        status: { in: ["CONFIRMED" as const, "CHECKED_IN" as const] },
      },
      include: {
        gym: { select: { id: true, name: true, address: true, imageUrls: true, requiresVerification: true, slotsJson: true } },
        checkIn: { select: { status: true, verifiedAt: true } },
      },
    });

    let effectiveBooking: any = booking ? { ...booking, passCode: booking.passCode } : null;

    // If gym does not require verification and slot time has arrived/passed, reflect CHECKED_IN
    if (
      effectiveBooking &&
      effectiveBooking.gym?.requiresVerification === false &&
      effectiveBooking.status === "CONFIRMED" &&
      isBookingSlotPast(effectiveBooking.visitDate, currentSlotWindow(effectiveBooking.timeSlot, effectiveBooking.gym?.slotsJson))
    ) {
      effectiveBooking = {
        ...effectiveBooking,
        status: "CHECKED_IN",
        checkIn: {
          ...effectiveBooking.checkIn,
          status: "VERIFIED" as any,
          verifiedAt: effectiveBooking.checkIn?.verifiedAt || new Date(),
        },
      };
    }

    if (effectiveBooking) {
      const tokenNum = effectiveBooking.tokenNumber || ((parseInt(effectiveBooking.id.replace(/\D/g, "").slice(-3) || "1", 10) % 999) + 1);
      effectiveBooking = {
        ...effectiveBooking,
        tokenNumber: tokenNum,
        gymPrefix: getGymPrefix(effectiveBooking.gym?.name),
        tokenFormatted: String(tokenNum).padStart(3, "0"),
        timeSlot: currentSlotWindow(effectiveBooking.timeSlot, effectiveBooking.gym?.slotsJson),
      };
      if (effectiveBooking.gym) {
        delete effectiveBooking.gym.slotsJson;
      }
    }

    res.json({ booking: effectiveBooking });
  }
);

async function recordExtraVisitPayout(tx: any, gym: Parameters<typeof visitPayoutInr>[0] & { id: string; name: string }): Promise<void> {
  const extraVisitPayoutPaise = Math.round(visitPayoutInr(gym) * 100);
  if (extraVisitPayoutPaise <= 0) return;
  const pendingExtraPayout = await tx.gymPayout.findFirst({
    where: {
      gymId: gym.id,
      status: "PENDING",
      payoutType: "EXTRA_VISITS",
    },
  });
  if (pendingExtraPayout) {
    await tx.gymPayout.update({
      where: { id: pendingExtraPayout.id },
      data: {
        amountPaise: { increment: extraVisitPayoutPaise },
        visitCount: { increment: 1 },
        periodEnd: new Date(),
        description: `Extra visits (${pendingExtraPayout.visitCount + 1} visits: 11th+ / credit visits) at ${gym.name}`,
      },
    });
    return;
  }
  await tx.gymPayout.create({
    data: {
      gymId: gym.id,
      payoutType: "EXTRA_VISITS",
      visitCount: 1,
      amountPaise: extraVisitPayoutPaise,
      status: "PENDING",
      periodStart: new Date(),
      periodEnd: new Date(),
      description: `Extra visits (11th+ / credit visits) at ${gym.name}`,
    },
  });
}

async function reverseOneExtraVisit(
  tx: any,
  gymId: string,
  gym: Parameters<typeof visitPayoutInr>[0],
): Promise<void> {
  const extraVisitPayoutPaise = Math.round(visitPayoutInr(gym) * 100);
  const pending = await tx.gymPayout.findFirst({
    where: { gymId, status: "PENDING", payoutType: "EXTRA_VISITS" },
  });
  if (!pending) return;
  if (pending.visitCount > 1) {
    await tx.gymPayout.update({
      where: { id: pending.id },
      data: {
        amountPaise: Math.max(0, pending.amountPaise - extraVisitPayoutPaise),
        visitCount: Math.max(0, pending.visitCount - 1),
      },
    });
    return;
  }
  await tx.gymPayout.delete({ where: { id: pending.id } });
}

/** Puts one plan visit back without going above the plan, even if two cancels overlap. */
async function restoreOnePlanVisit(tx: any, membershipId: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await tx.membership.findUnique({ where: { id: membershipId } });
    if (!current) return;
    const restored = restorePrimaryVisit(
      current.primaryGymVisits ?? 0,
      current.mandatoryVisits,
      current.cycleNumber || 1,
    );
    const wrote = await tx.membership.updateMany({
      where: { id: membershipId, primaryGymVisits: current.primaryGymVisits },
      data: {
        primaryGymVisits: restored.nextRemaining,
        completedVisits: restored.completed,
      },
    });
    if (wrote.count === 1) return;
  }
  throw createError("Could not restore the visit. Try again.", 409, "VisitRestoreConflict");
}

// ─── DELETE /api/bookings/:id ─────────────────────────────────────────────────
/**
 * Cancel a booking and refund credits.
 * Only allowed if visit is > 2 hours away (to prevent abuse).
 */
function bookingWorkoutTime(visitDate: Date, timeSlot?: string | null): Date {
  const bookingDateKey = kolkataDateKey(visitDate);
  let workoutTime = new Date(`${bookingDateKey}T12:00:00+05:30`);
  try {
    const slotPart = (timeSlot || "").split(/[-–—]/)[0].trim();
    const timeParts = slotPart.match(/(\d+):(\d+)\s*(AM|PM)?/i);
    if (timeParts) {
      let h = parseInt(timeParts[1], 10);
      const m = parseInt(timeParts[2], 10);
      const meridian = timeParts[3]?.toUpperCase();
      if (meridian === "PM" && h < 12) h += 12;
      if (meridian === "AM" && h === 12) h = 0;
      workoutTime = new Date(
        `${bookingDateKey}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`
      );
    }
  } catch {}
  return workoutTime;
}

const cancelBookingHandler = async (req: Request, res: Response): Promise<void> => {
  const bookingId = req.params.id as string;

  const result = await prisma.$transaction(async (tx) => {
    // Fetch booking, wallet, and membership in parallel to cut sequential DB round-trips.
    const [booking, wallet, membership] = await Promise.all([
      tx.booking.findFirst({
        where: { id: bookingId, userId: req.dbUserId! },
        include: {
          gym: {
            select: {
              name: true,
              monthlyPrice: true,
              creditCost: true,
              payoutModel: true,
              payoutCommissionRate: true,
              payoutFixedPerVisit: true
            }
          }
        },
      }),
      tx.creditWallet.findUnique({
        where: { userId: req.dbUserId! },
      }),
      tx.membership.findFirst({
        where: { userId: req.dbUserId! },
      }),
    ]);

    if (!booking) throw createError("Booking not found.", 404, "BookingNotFound");
    if (!["PENDING", "CONFIRMED"].includes(booking.status)) {
      throw createError(
        "Only pending or confirmed bookings can be cancelled.",
        400,
        "CancellationNotAllowed"
      );
    }

    const workoutTime = bookingWorkoutTime(booking.visitDate, booking.timeSlot);

    const now = new Date();
    if (isCancellationTooLate(workoutTime, now)) {
      throw createError(
        "Bookings can only be cancelled more than 2 hours before the visit.",
        400,
        "CancellationTooLate"
      );
    }

    const currentBalance = wallet?.balance || 0;
    if (booking.creditsDeducted <= 0 && currentBalance < 2) {
      throw createError(
        `Cannot cancel booking: A flat 2 Credits fee is required, but your wallet balance is only ${currentBalance} Credits.`,
        400,
        "InsufficientCredits"
      );
    }

    // Atomic state transition prevents duplicate cancellation / double refund on rapid taps.
    const statusUpdate = await tx.booking.updateMany({
      where: { id: booking.id, status: { in: ["PENDING", "CONFIRMED"] } },
      data: { status: "CANCELLED" },
    });
    if (statusUpdate.count !== 1) {
      throw createError(
        "Only pending or confirmed bookings can be cancelled.",
        400,
        "CancellationNotAllowed"
      );
    }

    let refundedCredits = 0;
    let newBalance = currentBalance;
    const gymName = booking.gym.name;

    if (booking.creditsDeducted > 0) {
      // Credit booking: refund = booked - 2 credits fee (flat 2 fee). Never negative.
      refundedCredits = creditCancelRefund(booking.creditsDeducted);
      const updatedWallet = refundedCredits > 0
        ? await tx.creditWallet.update({
            where: { userId: req.dbUserId! },
            data: { balance: { increment: refundedCredits } },
          })
        : null;
      if (updatedWallet) {
        newBalance = updatedWallet.balance;
        await tx.creditTransaction.create({
          data: {
            userId: req.dbUserId!,
            walletId: updatedWallet.id,
            type: "REFUND",
            amount: refundedCredits,
            balanceAfter: updatedWallet.balance,
            description: `Cancellation at ${gymName} — ${refundedCredits} credits refunded (flat 2 credits fee deducted).`,
            bookingId: booking.id,
          },
        });
      }
      await reverseOneExtraVisit(tx, booking.gymId, booking.gym);
    } else {
      // 0 credits booked. A plan visit is restored. A coupon that zeroed a credit visit is not.
      const originalTx = await tx.creditTransaction.findFirst({
        where: { bookingId: booking.id, type: "VISIT_SPEND" },
        select: { description: true },
      });
      const wasPrimaryVisit = originalTx
        ? isPrimaryVisitBooking(booking.creditsDeducted, originalTx.description)
        : Boolean(membership && membership.primaryGymId === booking.gymId);
      const hostedOnPlanVisit = Boolean(originalTx?.description?.includes("Partner payout recorded."));

      const updatedWallet = await decrementCredits(tx, req.dbUserId!, 2);
      newBalance = updatedWallet.balance;
      if (wasPrimaryVisit && membership) {
        await restoreOnePlanVisit(tx, membership.id);
        if (hostedOnPlanVisit) await reverseOneExtraVisit(tx, booking.gymId, booking.gym);
      } else if (!wasPrimaryVisit) {
        await reverseOneExtraVisit(tx, booking.gymId, booking.gym);
      }

      await tx.creditTransaction.create({
        data: {
          userId: req.dbUserId!,
          walletId: updatedWallet.id,
          type: "VISIT_SPEND",
          amount: -2,
          balanceAfter: updatedWallet.balance,
          description: wasPrimaryVisit
            ? `Cancellation fee (flat 2 credits) for mandatory visit at ${gymName}.`
            : `Cancellation fee (flat 2 credits) for visit at ${gymName}.`,
          bookingId: booking.id,
        },
      });
    }

    return { refundedCredits, newBalance, gymName };
  }, { maxWait: 4000, timeout: 8000 });

  sendPushNotification(
    req.dbUserId!,
    "Booking cancelled",
    `Your visit at ${result.gymName} was cancelled with a 2 Credits fee applied.`
  ).catch(e => console.error(e));

  res.json({
    message: "Booking cancelled successfully with a 2 Credits fee applied.",
    refundedCredits: result.refundedCredits,
    newCreditBalance: result.newBalance,
    tax: cancellationChargePreview(2),
  });
};

router.delete("/:id", requireAuth, cancelBookingHandler);
router.post("/:id/cancel", requireAuth, cancelBookingHandler);

const CASH_CANCELLATION_FEE_PAISE = 2000;

/**
 * Applies a paid cash ₹20 cancellation fee order inside a DB transaction.
 * Cancels the booking and refunds all deducted booking credits / restores the plan visit,
 * without deducting credits for the fee (since it was settled in cash).
 */
export async function applyCashCancellationInTx(
  tx: any,
  userId: string,
  bookingId: string,
  paymentReferenceId: string
): Promise<void> {
  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    include: { gym: true },
  });
  if (!booking || booking.userId !== userId) {
    throw createError("Booking not found.", 404, "BookingNotFound");
  }
  if (!["PENDING", "CONFIRMED"].includes(booking.status)) {
    return; // Already cancelled or completed
  }

  const updated = await tx.booking.updateMany({
    where: { id: booking.id, status: { in: ["PENDING", "CONFIRMED"] } },
    data: { status: "CANCELLED" },
  });
  if (updated.count !== 1) return;

  const membership = await tx.membership.findUnique({ where: { userId } });
  const gymName = booking.gym.name;

  if (booking.creditsDeducted > 0) {
    const updatedWallet = await tx.creditWallet.update({
      where: { userId },
      data: { balance: { increment: booking.creditsDeducted } },
    });
    await tx.creditTransaction.create({
      data: {
        userId,
        walletId: updatedWallet.id,
        type: "REFUND",
        amount: booking.creditsDeducted,
        balanceAfter: updatedWallet.balance,
        description: `Cancellation at ${gymName} — ${booking.creditsDeducted} credits refunded (₹20 fee paid in cash).`,
        bookingId: booking.id,
        referenceId: paymentReferenceId,
      },
    });
    await reverseOneExtraVisit(tx, booking.gymId, booking.gym);
    return;
  }

  const originalTx = await tx.creditTransaction.findFirst({
    where: { bookingId: booking.id, type: "VISIT_SPEND" },
    select: { description: true },
  });
  const wasPrimaryVisit = originalTx
    ? isPrimaryVisitBooking(booking.creditsDeducted, originalTx.description)
    : Boolean(membership && membership.primaryGymId === booking.gymId);
  const hostedOnPlanVisit = Boolean(originalTx?.description?.includes("Partner payout recorded."));

  if (wasPrimaryVisit && membership) {
    await restoreOnePlanVisit(tx, membership.id);
    if (hostedOnPlanVisit) await reverseOneExtraVisit(tx, booking.gymId, booking.gym);
  } else if (!wasPrimaryVisit) {
    await reverseOneExtraVisit(tx, booking.gymId, booking.gym);
  }
}

router.post(
  "/:id/cancel-cash-order",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    if (!isPluralConfigured()) {
      res.status(503).json({
        error: "PaymentsNotConfigured",
        message: "Card payments are not configured.",
      });
      return;
    }

    const bookingId = String(req.params.id || "");
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { gym: true },
    });
    if (!booking || booking.userId !== req.dbUserId) {
      res.status(404).json({ error: "BookingNotFound", message: "Booking not found." });
      return;
    }
    if (!["PENDING", "CONFIRMED"].includes(booking.status)) {
      res.status(400).json({ error: "CancellationNotAllowed", message: "Only pending or confirmed bookings can be cancelled." });
      return;
    }
    const workoutTime = bookingWorkoutTime(booking.visitDate, booking.timeSlot);
    if (isCancellationTooLate(workoutTime, new Date())) {
      res.status(400).json({ error: "CancellationTooLate", message: "Bookings can only be cancelled more than 2 hours before the visit." });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: req.dbUserId! },
      select: { phone: true, email: true, name: true, address: true, city: true, state: true, pincode: true },
    });
    const merchantReference = `can_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const pluralOrder = await createPluralOrder({
      merchantReference,
      amountPaise: CASH_CANCELLATION_FEE_PAISE,
      userId: req.dbUserId!,
      customerPhone: user?.phone || undefined,
      customerEmail: user?.email || undefined,
      customerName: user?.name || undefined,
      customerAddress: user?.address || undefined,
      customerCity: user?.city || undefined,
      customerState: user?.state || undefined,
      customerPincode: user?.pincode || undefined,
    });

    await (prisma as any).paymentOrder.create({
      data: {
        userId: req.dbUserId!,
        gatewayOrderId: pluralOrder.orderId,
        amountPaise: CASH_CANCELLATION_FEE_PAISE,
        creditsToAdd: 0,
        cashToAddPaise: 0,
        purpose: "CANCELLATION_FEE",
        metaJson: JSON.stringify({
          merchantReference,
          gateway: "PLURAL",
          bookingId: booking.id,
          primaryGymId: booking.gymId,
          gymName: booking.gym.name,
        }),
        status: "CREATED",
      },
    });

    res.status(200).json({
      gateway: "PLURAL",
      orderId: pluralOrder.orderId,
      redirectUrl: pluralOrder.redirectUrl,
      amount: CASH_CANCELLATION_FEE_PAISE,
      currency: "INR",
      bookingId: booking.id,
    });
  }
);

export default router;
