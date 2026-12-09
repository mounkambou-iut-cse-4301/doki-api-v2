-- CreateTable
CREATE TABLE `LoginOtp` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `challengeId` VARCHAR(64) NOT NULL,
    `userId` INTEGER NOT NULL,
    `scope` ENUM('ADMIN', 'HOPITAL') NOT NULL,
    `otpHash` VARCHAR(191) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `resendCount` INTEGER NOT NULL DEFAULT 0,
    `lastSentAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `LoginOtp_challengeId_key`(`challengeId`),
    INDEX `LoginOtp_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `LoginOtp` ADD CONSTRAINT `LoginOtp_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`userId`) ON DELETE CASCADE ON UPDATE CASCADE;

