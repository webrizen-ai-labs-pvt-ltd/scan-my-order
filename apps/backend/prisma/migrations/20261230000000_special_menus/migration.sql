-- Give up quickly instead of queueing live requests behind this change
SET lock_timeout = '3s';

-- Dishes that exist only for special menus (hidden while none of theirs is on)
ALTER TABLE "MenuItem" ADD COLUMN "specialOnly" BOOLEAN NOT NULL DEFAULT false;

-- Temporary menus (New Year, happy hour): their own prices on top of the normal menu, which never changes
CREATE TABLE "SpecialMenu" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "message" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "onlyThese" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "days" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "fromMinute" INTEGER,
    "toMinute" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpecialMenu_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SpecialMenuItem" (
    "id" TEXT NOT NULL,
    "specialMenuId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "price" INTEGER,
    "optionPrices" JSONB,

    CONSTRAINT "SpecialMenuItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SpecialMenu_storeId_idx" ON "SpecialMenu"("storeId");
CREATE INDEX "SpecialMenuItem_menuItemId_idx" ON "SpecialMenuItem"("menuItemId");
CREATE UNIQUE INDEX "SpecialMenuItem_specialMenuId_menuItemId_key" ON "SpecialMenuItem"("specialMenuId", "menuItemId");

ALTER TABLE "SpecialMenu" ADD CONSTRAINT "SpecialMenu_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpecialMenuItem" ADD CONSTRAINT "SpecialMenuItem_specialMenuId_fkey" FOREIGN KEY ("specialMenuId") REFERENCES "SpecialMenu"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpecialMenuItem" ADD CONSTRAINT "SpecialMenuItem_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Only the backend reads these
ALTER TABLE "SpecialMenu" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SpecialMenuItem" ENABLE ROW LEVEL SECURITY;
