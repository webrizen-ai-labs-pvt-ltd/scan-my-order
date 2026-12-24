-- Give up quickly instead of queueing live requests behind this change
SET lock_timeout = '3s';

-- Ready table orders count as served on their own after this many minutes (0 = off, the default)
ALTER TABLE "Store" ADD COLUMN "autoServeMinutes" INTEGER NOT NULL DEFAULT 0;
