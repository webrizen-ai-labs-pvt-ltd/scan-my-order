-- Kitchen orders become Ready on their own after this many minutes (0 = off)
ALTER TABLE "Store" ADD COLUMN "autoReadyMinutes" INTEGER NOT NULL DEFAULT 10;

-- Promo codes listed to guests in the menu's promo dropdown
ALTER TABLE "PromoCode" ADD COLUMN "showToGuests" BOOLEAN NOT NULL DEFAULT false;
