"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureSchema = ensureSchema;
const prisma_1 = __importDefault(require("./prisma"));
const STATEMENTS = [
    "ALTER TABLE `payment_orders` ADD COLUMN `purpose` VARCHAR(32) NOT NULL DEFAULT 'CREDITS'",
    "ALTER TABLE `payment_orders` ADD COLUMN `metaJson` TEXT NULL",
    "UPDATE `users` SET `phone` = NULL WHERE `phone` = ''",
    `CREATE TABLE IF NOT EXISTS \`otp_codes\` (
    \`phone\` VARCHAR(64) NOT NULL,
    \`codeHash\` VARCHAR(64) NOT NULL,
    \`expiresAt\` DATETIME(3) NOT NULL,
    \`attempts\` INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (\`phone\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS \`rate_limits\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`count\` INTEGER NOT NULL,
    \`resetAt\` DATETIME(3) NOT NULL,
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    "ALTER TABLE `otp_codes` MODIFY `phone` VARCHAR(64) NOT NULL",
    "ALTER TABLE `gyms` ADD COLUMN `customGymId` VARCHAR(191) NULL",
    "ALTER TABLE `gyms` ADD COLUMN `ownerName` VARCHAR(191) NULL",
    "ALTER TABLE `gyms` ADD COLUMN `bankDetailsJson` TEXT NULL",
    "ALTER TABLE `gyms` ADD COLUMN `weekdayHours` VARCHAR(191) NULL",
    "ALTER TABLE `gyms` ADD COLUMN `weekendHours` VARCHAR(191) NULL",
    "ALTER TABLE `gyms` ADD COLUMN `googleMapsUrl` TEXT NULL",
    "ALTER TABLE `gyms` ADD COLUMN `monthlyPrice` INTEGER NULL",
    "ALTER TABLE `gyms` MODIFY `monthlyPrice` INTEGER NULL",
    "ALTER TABLE `gyms` ADD COLUMN `cappingMode` VARCHAR(191) NULL DEFAULT 'DAILY_TOTAL'",
    "ALTER TABLE `gyms` ADD COLUMN `maxDailyVisits` INTEGER NULL DEFAULT 25",
    "ALTER TABLE `gyms` ADD COLUMN `maxSlotVisits` INTEGER NULL",
    "ALTER TABLE `gyms` ADD COLUMN `slotsJson` TEXT NULL",
    "ALTER TABLE `gyms` ADD COLUMN `exteriorImageUrl` TEXT NULL",
    "ALTER TABLE `gyms` ADD COLUMN `interiorImageUrls` JSON NULL",
    "ALTER TABLE `gyms` ADD COLUMN `payoutModel` VARCHAR(191) NULL DEFAULT 'COMMISSION_PERCENTAGE'",
    "ALTER TABLE `gyms` ADD COLUMN `payoutCommissionRate` DOUBLE NULL DEFAULT 20",
    "ALTER TABLE `gyms` ADD COLUMN `payoutFixedPerVisit` DOUBLE NULL",
    "ALTER TABLE `gyms` ADD COLUMN `paymentCycle` VARCHAR(191) NULL DEFAULT 'WEEKLY'",
    "ALTER TABLE `gyms` ADD COLUMN `isGstRegistered` BOOLEAN NULL DEFAULT false",
    "ALTER TABLE `gyms` ADD COLUMN `gstNumber` VARCHAR(191) NULL",
    "ALTER TABLE `gyms` ADD COLUMN `invoicePrefix` VARCHAR(191) NULL",
    "CREATE UNIQUE INDEX `gyms_customGymId_key` ON `gyms`(`customGymId`)",
    `CREATE TABLE IF NOT EXISTS \`marketplace_items\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`title\` VARCHAR(191) NOT NULL,
    \`description\` TEXT NOT NULL,
    \`pricePaise\` INTEGER NOT NULL,
    \`imageUrl\` TEXT NOT NULL,
    \`inStock\` BOOLEAN NOT NULL DEFAULT true,
    \`storeCategory\` VARCHAR(64) NOT NULL DEFAULT 'ZONOFIT_COMMON',
    \`sizes\` JSON NULL,
    \`colors\` JSON NULL,
    \`imageUrls\` JSON NULL,
    \`brand\` VARCHAR(191) NULL,
    \`info\` TEXT NULL,
    \`pack\` VARCHAR(191) NULL,
    \`optionLabel\` VARCHAR(191) NULL,
    \`mrpPaise\` INTEGER NULL,
    \`variants\` JSON NULL,
    \`specs\` JSON NULL,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS \`marketplace_orders\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`userId\` VARCHAR(191) NOT NULL,
    \`itemId\` VARCHAR(191) NOT NULL,
    \`quantity\` INTEGER NOT NULL DEFAULT 1,
    \`totalPaise\` INTEGER NOT NULL,
    \`status\` VARCHAR(191) NOT NULL DEFAULT 'PLACED',
    \`selectedSize\` VARCHAR(191) NULL,
    \`selectedColor\` VARCHAR(191) NULL,
    \`creditsSpent\` INTEGER NOT NULL DEFAULT 0,
    \`addressJson\` TEXT NULL,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    "ALTER TABLE `marketplace_items` ADD COLUMN `imageUrls` JSON NULL",
    "ALTER TABLE `marketplace_items` ADD COLUMN `brand` VARCHAR(191) NULL",
    "ALTER TABLE `marketplace_items` ADD COLUMN `info` TEXT NULL",
    "ALTER TABLE `marketplace_items` ADD COLUMN `pack` VARCHAR(191) NULL",
    "ALTER TABLE `marketplace_items` ADD COLUMN `optionLabel` VARCHAR(191) NULL",
    "ALTER TABLE `marketplace_items` ADD COLUMN `mrpPaise` INTEGER NULL",
    "ALTER TABLE `marketplace_items` ADD COLUMN `variants` JSON NULL",
    "ALTER TABLE `marketplace_items` ADD COLUMN `specs` JSON NULL",
    "ALTER TABLE `marketplace_items` MODIFY COLUMN `imageUrl` TEXT NOT NULL",
    "ALTER TABLE `marketplace_orders` ADD COLUMN `creditsSpent` INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE `marketplace_orders` ADD COLUMN `addressJson` TEXT NULL",
    "ALTER TABLE `credit_transactions` MODIFY COLUMN `type` ENUM('MEMBERSHIP_GRANT','VISIT_SPEND','PURCHASE','BONUS','CONVERSION','RECONVERSION','EXPIRY','REFUND','MARKETPLACE_SPEND') NOT NULL",
    "ALTER TABLE `gyms` ADD COLUMN `requiresVerification` BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE `bookings` ADD COLUMN `tokenNumber` INTEGER NULL",
    "ALTER TABLE `memberships` ADD COLUMN `pendingRenewalJson` TEXT NULL",
    `CREATE TABLE IF NOT EXISTS \`launch_game_entries\` (
    \`phone\` VARCHAR(10) NOT NULL,
    \`name\` VARCHAR(80) NOT NULL,
    \`age\` INTEGER NOT NULL,
    \`sex\` VARCHAR(16) NOT NULL,
    \`gym\` VARCHAR(120) NOT NULL,
    \`customGym\` VARCHAR(120) NOT NULL,
    \`instagram\` VARCHAR(40) NOT NULL,
    \`pid\` VARCHAR(32) NOT NULL,
    \`level\` INTEGER NULL,
    \`outcome\` VARCHAR(16) NULL,
    \`youScore\` INTEGER NULL,
    \`zonofitScore\` INTEGER NULL,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`phone\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS \`launch_referral_codes\` (
    \`code\` VARCHAR(16) NOT NULL,
    \`phone\` VARCHAR(10) NOT NULL,
    \`percentTenths\` INTEGER NOT NULL,
    \`reward\` VARCHAR(32) NOT NULL,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`code\`, \`phone\`),
    KEY \`launch_referral_codes_code\` (\`code\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS \`launch_referral_uses\` (
    \`userId\` VARCHAR(191) NOT NULL,
    \`code\` VARCHAR(16) NOT NULL,
    \`percentTenths\` INTEGER NOT NULL,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`redeemedAt\` DATETIME(3) NULL,
    PRIMARY KEY (\`userId\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    "ALTER TABLE `launch_referral_uses` ADD COLUMN `redeemedAt` DATETIME(3) NULL",
    `CREATE TABLE IF NOT EXISTS \`referral_progress\` (
    \`friendId\` VARCHAR(191) NOT NULL,
    \`referrerId\` VARCHAR(191) NOT NULL,
    \`creditsGranted\` INTEGER NOT NULL DEFAULT 0,
    \`qualified\` TINYINT NOT NULL DEFAULT 0,
    \`friendGymPrice\` INTEGER NOT NULL DEFAULT 0,
    \`referrerGymPrice\` INTEGER NOT NULL DEFAULT 0,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`friendId\`),
    KEY \`referral_progress_referrerId\` (\`referrerId\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS \`referral_free_months\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`userId\` VARCHAR(191) NOT NULL,
    \`worthRupees\` INTEGER NOT NULL,
    \`status\` VARCHAR(16) NOT NULL DEFAULT 'open',
    \`cycleNumber\` INTEGER NOT NULL,
    \`redeemedAt\` DATETIME(3) NULL,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`referral_free_months_user_cycle\` (\`userId\`, \`cycleNumber\`),
    KEY \`referral_free_months_user_status\` (\`userId\`, \`status\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS \`feature_feedback\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`userId\` VARCHAR(191) NOT NULL,
    \`featureName\` VARCHAR(191) NOT NULL,
    \`comment\` TEXT NOT NULL,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`id\`),
    KEY \`feature_feedback_userId\` (\`userId\`),
    KEY \`feature_feedback_feature_created\` (\`featureName\`, \`createdAt\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    "ALTER TABLE `feature_feedback` MODIFY `comment` TEXT NOT NULL",
    "ALTER TABLE `feature_feedback` ADD INDEX `feature_feedback_feature_created` (`featureName`, `createdAt`)",
    "UPDATE `gym_plans` SET `initialPeriodMonths` = 4 WHERE `initialPeriodMonths` = 1",
    "ALTER TABLE `users` ADD COLUMN `portalUsername` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL",
    "ALTER TABLE `users` ADD COLUMN `passkeyHash` VARCHAR(191) NULL",
    "CREATE UNIQUE INDEX `users_portalUsername_key` ON `users`(`portalUsername`)",
    "ALTER TABLE `gym_payouts` ADD COLUMN `payoutType` VARCHAR(64) NOT NULL DEFAULT 'UPFRONT_10_VISITS'",
    "ALTER TABLE `gym_payouts` ADD COLUMN `visitCount` INTEGER NOT NULL DEFAULT 10",
    "ALTER TABLE `gym_payouts` ADD COLUMN `description` TEXT NULL",
    "ALTER TABLE `gym_payouts` ADD COLUMN `referenceNote` VARCHAR(191) NULL",
    "UPDATE `gyms` SET `state` = 'Rajasthan' WHERE LOWER(`city`) = 'udaipur' AND (`state` IS NULL OR `state` = 'Maharashtra' OR `state` = '')",
    "ALTER TABLE `users` ADD COLUMN `city` VARCHAR(191) NULL",
    "ALTER TABLE `users` ADD COLUMN `state` VARCHAR(191) NULL",
    "ALTER TABLE `users` ADD COLUMN `address` TEXT NULL",
    "ALTER TABLE `users` ADD COLUMN `pincode` VARCHAR(32) NULL",
    "ALTER TABLE `gyms` ADD COLUMN `authMode` VARCHAR(32) NULL DEFAULT 'BOTH'",
    "ALTER TABLE `gyms` ADD COLUMN `deskPin` VARCHAR(64) NULL",
    `CREATE TABLE IF NOT EXISTS \`location_alerts\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`userId\` VARCHAR(191) NOT NULL,
    \`gymId\` VARCHAR(191) NOT NULL,
    \`distanceMeters\` DOUBLE NOT NULL,
    \`status\` VARCHAR(64) NOT NULL DEFAULT 'FLAGGED',
    \`detectedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`adminNotes\` TEXT NULL,
    PRIMARY KEY (\`id\`),
    INDEX \`location_alerts_userId_idx\` (\`userId\`),
    INDEX \`location_alerts_gymId_idx\` (\`gymId\`),
    INDEX \`location_alerts_status_idx\` (\`status\`),
    INDEX \`location_alerts_detectedAt_idx\` (\`detectedAt\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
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
    "ALTER TABLE `memberships` ADD COLUMN `gymApprovalStatus` VARCHAR(16) NOT NULL DEFAULT 'APPROVED'",
    "ALTER TABLE `memberships` ADD COLUMN `gymApprovedAt` DATETIME(3) NULL",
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
    "ALTER TABLE `system_settings` ADD COLUMN `geofenceRadiusMeters` INTEGER NOT NULL DEFAULT 30",
    "ALTER TABLE `system_settings` ADD COLUMN `geofenceMaxAccuracyMeters` INTEGER NOT NULL DEFAULT 35",
    "ALTER TABLE `system_settings` ADD COLUMN `geofenceDwellMinutes` INTEGER NOT NULL DEFAULT 10",
    "ALTER TABLE `system_settings` ADD COLUMN `marketingAdSpendPaise` INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE `gyms` ADD COLUMN `geofenceRadiusMeters` INTEGER NULL",
    `CREATE TABLE IF NOT EXISTS \`geofence_dwells\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`userId\` VARCHAR(191) NOT NULL,
    \`gymId\` VARCHAR(191) NOT NULL,
    \`distanceMeters\` DOUBLE NOT NULL,
    \`firstSeenAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`lastSeenAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`pingCount\` INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`geofence_dwells_userId_gymId_key\` (\`userId\`, \`gymId\`),
    KEY \`geofence_dwells_lastSeenAt_idx\` (\`lastSeenAt\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS \`invoice_counters\` (
    \`id\` VARCHAR(64) NOT NULL,
    \`series\` VARCHAR(16) NOT NULL,
    \`fyCode\` VARCHAR(16) NOT NULL,
    \`nextSeq\` INTEGER NOT NULL DEFAULT 1,
    \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`id\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS \`tax_invoices\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`invoiceNumber\` VARCHAR(32) NOT NULL,
    \`documentType\` VARCHAR(24) NOT NULL DEFAULT 'TAX_INVOICE',
    \`situation\` VARCHAR(48) NOT NULL,
    \`fyCode\` VARCHAR(16) NOT NULL,
    \`seqNumber\` INTEGER NOT NULL,
    \`userId\` VARCHAR(191) NOT NULL,
    \`orderId\` VARCHAR(191) NULL,
    \`gatewayOrderId\` VARCHAR(191) NULL,
    \`paymentReferenceId\` VARCHAR(191) NULL,
    \`bookingId\` VARCHAR(191) NULL,
    \`originalInvoiceId\` VARCHAR(191) NULL,
    \`originalInvoiceNumber\` VARCHAR(32) NULL,
    \`paidPaise\` INTEGER NOT NULL,
    \`taxablePaise\` INTEGER NOT NULL,
    \`cgstPaise\` INTEGER NOT NULL,
    \`sgstPaise\` INTEGER NOT NULL,
    \`totalTaxPaise\` INTEGER NOT NULL,
    \`priceInclPaise\` INTEGER NOT NULL,
    \`creditAdjustedPaise\` INTEGER NOT NULL DEFAULT 0,
    \`documentJson\` LONGTEXT NOT NULL,
    \`emailedAt\` DATETIME(3) NULL,
    \`emailError\` TEXT NULL,
    \`issuedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    \`retainUntil\` DATETIME(3) NOT NULL,
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`tax_invoices_invoiceNumber_key\` (\`invoiceNumber\`),
    UNIQUE KEY \`tax_invoices_orderId_key\` (\`orderId\`),
    KEY \`tax_invoices_userId_issuedAt_idx\` (\`userId\`, \`issuedAt\`),
    KEY \`tax_invoices_gatewayOrderId_idx\` (\`gatewayOrderId\`),
    KEY \`tax_invoices_originalInvoiceId_idx\` (\`originalInvoiceId\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    "ALTER TABLE `system_settings` ADD COLUMN `androidLatestVersionCode` INTEGER NOT NULL DEFAULT 7",
    "ALTER TABLE `system_settings` ADD COLUMN `androidMinVersionCode` INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE `system_settings` ADD COLUMN `androidLatestVersionName` VARCHAR(32) NOT NULL DEFAULT '1.0.0'",
    "ALTER TABLE `system_settings` ADD COLUMN `androidUpdateNotes` TEXT NULL",
    `CREATE TABLE IF NOT EXISTS \`gym_suggestions\` (
    \`id\` VARCHAR(191) NOT NULL,
    \`gymName\` VARCHAR(120) NOT NULL,
    \`area\` VARCHAR(120) NOT NULL,
    \`suggestedBy\` VARCHAR(120) NOT NULL DEFAULT '',
    \`contact\` VARCHAR(80) NOT NULL DEFAULT '',
    \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (\`id\`),
    KEY \`gym_suggestions_createdAt_idx\` (\`createdAt\`)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
];
function safeDbMessage(err) {
    const message = String(err?.message ?? "");
    if (/\d{8,}/.test(message))
        return "database error";
    return message.slice(0, 240);
}
async function columnExists(table, column) {
    const rows = await prisma_1.default.$queryRaw `
    SELECT COUNT(*) AS n
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = ${table}
      AND column_name = ${column}
  `;
    return Number(rows[0]?.n ?? 0) > 0;
}
async function indexExists(table, index) {
    const rows = await prisma_1.default.$queryRaw `
    SELECT COUNT(*) AS n
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = ${table}
      AND index_name = ${index}
  `;
    return Number(rows[0]?.n ?? 0) > 0;
}
/** Renames the old gateway column in place. Existing Pine Labs order ids stay on the same rows. */
async function renamePaymentOrderColumn() {
    try {
        const hasOld = await columnExists("payment_orders", "razorpayOrderId");
        const hasNew = await columnExists("payment_orders", "gatewayOrderId");
        if (hasOld && !hasNew) {
            await prisma_1.default.$executeRawUnsafe("ALTER TABLE `payment_orders` CHANGE `razorpayOrderId` `gatewayOrderId` VARCHAR(191) NOT NULL");
        }
        if (await indexExists("payment_orders", "payment_orders_razorpayOrderId_key")) {
            await prisma_1.default.$executeRawUnsafe("ALTER TABLE `payment_orders` RENAME INDEX `payment_orders_razorpayOrderId_key` TO `payment_orders_gatewayOrderId_key`");
        }
    }
    catch (err) {
        console.warn("[ensureSchema]", safeDbMessage(err));
    }
}
/** Adds columns and tables introduced after the first MySQL deploy. Safe to run on every boot. */
async function ensureSchema() {
    await renamePaymentOrderColumn();
    for (const sql of STATEMENTS) {
        try {
            await prisma_1.default.$executeRawUnsafe(sql);
        }
        catch (err) {
            const message = safeDbMessage(err);
            if (/duplicate|exists|check that column/i.test(message))
                continue;
            console.warn("[ensureSchema]", message);
        }
    }
    await ensureUniquePhones();
}
async function phoneIndexExists() {
    const rows = await prisma_1.default.$queryRaw `
    SELECT COUNT(*) AS n
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'users'
      AND index_name = 'users_phone_key'
  `;
    return Number(rows[0]?.n ?? 0) > 0;
}
/** Phones that are not already the stored 10-digit form. */
async function countNonCanonicalPhones() {
    try {
        const rows = await prisma_1.default.$queryRaw `
      SELECT COUNT(*) AS n FROM users
      WHERE phone IS NOT NULL AND phone <> '' AND phone NOT REGEXP '^[0-9]{10}$'
    `;
        return Number(rows[0]?.n ?? 0);
    }
    catch {
        return 1;
    }
}
async function dropPhoneIndex() {
    try {
        await prisma_1.default.$executeRawUnsafe("DROP INDEX `users_phone_key` ON `users`");
    }
    catch (err) {
        const message = safeDbMessage(err);
        if (/check that|doesn't exist|does not exist|can't drop|1091/i.test(message))
            return;
        console.warn("[ensureSchema]", message);
    }
}
async function normalizeStoredPhones(db) {
    await db.$executeRawUnsafe(`
    UPDATE \`users\`
    SET \`phone\` = RIGHT(REGEXP_REPLACE(\`phone\`, '[^0-9]', ''), 10)
    WHERE \`phone\` IS NOT NULL AND CHAR_LENGTH(\`phone\`) > 0
  `);
    await db.$executeRawUnsafe(`
    UPDATE \`users\`
    SET \`phone\` = NULL
    WHERE \`phone\` IS NOT NULL AND CHAR_LENGTH(\`phone\`) <> 10
  `);
}
/** Keeps the oldest account for each number and clears the rest. Returns rows cleared. */
async function clearDuplicatePhones(db) {
    const cleared = await db.$executeRawUnsafe(`
    UPDATE \`users\` AS newer
    INNER JOIN \`users\` AS older
      ON newer.\`phone\` = older.\`phone\`
     AND newer.\`phone\` IS NOT NULL
     AND newer.\`phone\` <> ''
     AND (
       newer.\`createdAt\` > older.\`createdAt\`
       OR (newer.\`createdAt\` = older.\`createdAt\` AND newer.\`id\` > older.\`id\`)
     )
    SET newer.\`phone\` = NULL
  `);
    return Number(cleared);
}
async function ensureUniquePhones() {
    try {
        const indexReady = await phoneIndexExists();
        const messy = await countNonCanonicalPhones();
        if (indexReady && messy === 0)
            return;
        await dropPhoneIndex();
        try {
            await prisma_1.default.$transaction(async (tx) => {
                await tx.$executeRawUnsafe("SET SESSION sql_safe_updates = 0");
                await normalizeStoredPhones(tx);
            });
        }
        catch (err) {
            console.warn("[ensureSchema] Phone numbers were not rewritten to 10 digits.", safeDbMessage(err));
        }
        let cleared = 0;
        try {
            cleared = await prisma_1.default.$transaction(async (tx) => {
                await tx.$executeRawUnsafe("SET SESSION sql_safe_updates = 0");
                return clearDuplicatePhones(tx);
            });
        }
        catch (err) {
            console.warn("[ensureSchema] Duplicate phone cleanup did not finish.", safeDbMessage(err));
        }
        if (cleared > 0) {
            console.warn(`[ensureSchema] Cleared ${cleared} duplicate phone values. The oldest account kept each number.`);
        }
        await prisma_1.default.$executeRawUnsafe("CREATE UNIQUE INDEX `users_phone_key` ON `users`(`phone`)");
    }
    catch (err) {
        const message = safeDbMessage(err);
        if (/duplicate key name|already exists/i.test(message))
            return;
        if (/duplicate entry/i.test(message)) {
            console.warn("[ensureSchema] Unique phone index was not created because some numbers are still shared.");
            return;
        }
        console.warn("[ensureSchema]", message);
    }
}
//# sourceMappingURL=ensureSchema.js.map