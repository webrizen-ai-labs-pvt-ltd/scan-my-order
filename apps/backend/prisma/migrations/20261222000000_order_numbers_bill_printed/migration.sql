-- Daily order numbers (#1, #2, ... per store per business day); old orders stay unnumbered
ALTER TABLE "Order" ADD COLUMN "orderNo" INTEGER;
ALTER TABLE "Order" ADD COLUMN "orderDay" TEXT;
CREATE UNIQUE INDEX "Order_storeId_orderDay_orderNo_key" ON "Order"("storeId", "orderDay", "orderNo");

CREATE TABLE "OrderCounter" (
    "storeId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "OrderCounter_pkey" PRIMARY KEY ("storeId","day")
);

-- When a table's bill was printed for the guests
ALTER TABLE "TableSession" ADD COLUMN "billPrintedAt" TIMESTAMP(3);
