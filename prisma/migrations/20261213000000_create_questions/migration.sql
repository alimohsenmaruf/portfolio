CREATE TABLE `Question` (
    `id` VARCHAR(30) NOT NULL,
    `name` VARCHAR(60) NULL,
    `question` TEXT NOT NULL,
    `status` ENUM('DELIVERED', 'SEEN', 'ANSWERED', 'REJECTED') NOT NULL DEFAULT 'DELIVERED',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Question_createdAt_idx` (`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
