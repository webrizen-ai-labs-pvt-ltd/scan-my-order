-- Print stations: which kitchen tickets each device in the store prints
ALTER TABLE "Store" ADD COLUMN "printStations" JSONB DEFAULT '[]';
