const express = require("express");
const { createApiResponse } = require("@smo/shared");
const { asyncHandler } = require("../../middleware/async-handler");
const { authenticate } = require("../../middleware/auth");
const { getTables, createTable, updateTable, deleteTable } = require("./table-service");

const router = express.Router({ mergeParams: true });

router.use(authenticate);

// GET /api/stores/:storeId/tables
router.get("/", asyncHandler(async (req, res) => {
  const result = await getTables(req.user, req.params.storeId);
  res.json(createApiResponse(result));
}));

// POST /api/stores/:storeId/tables
router.post("/", asyncHandler(async (req, res) => {
  const result = await createTable(req.user, req.params.storeId, req.body);
  res.status(201).json(createApiResponse(result));
}));

// POST /api/stores/:storeId/tables/bulk  { from, to, capacity, area }  (a run of tables in one area)
router.post("/bulk", asyncHandler(async (req, res) => {
  const { createTables } = require("./table-service");
  res.status(201).json(createApiResponse(await createTables(req.user, req.params.storeId, req.body)));
}));

// POST /api/stores/:storeId/tables/rename-area  { from, to }
router.post("/rename-area", asyncHandler(async (req, res) => {
  const { renameArea } = require("./table-service");
  res.json(createApiResponse(await renameArea(req.user, req.params.storeId, req.body)));
}));

// PATCH /api/stores/:storeId/tables/:id
router.patch("/:id", asyncHandler(async (req, res) => {
  const result = await updateTable(req.user, req.params.storeId, req.params.id, req.body);
  res.json(createApiResponse(result));
}));

// DELETE /api/stores/:storeId/tables/:id
router.delete("/:id", asyncHandler(async (req, res) => {
  const result = await deleteTable(req.user, req.params.storeId, req.params.id);
  res.json(createApiResponse(result));
}));

// POST /api/stores/:storeId/tables/release  { tableIds: [], reason }  (manager frees stuck tables, one or many)
router.post("/release", asyncHandler(async (req, res) => {
  const { releaseTables } = require("./table-service");
  res.json(createApiResponse(await releaseTables(req.user, req.params.storeId, req.body)));
}));

// POST /api/stores/:storeId/tables/:id/free  { reason? }  (guests left: close the bill, clear calls)
router.post("/:id/free", asyncHandler(async (req, res) => {
  const { freeTable } = require("./table-service");
  res.json(createApiResponse(await freeTable(req.user, req.params.storeId, req.params.id, req.body)));
}));

// POST /api/stores/:storeId/tables/:id/move  { toTableId }  (shift the open bill to another table)
router.post("/:id/move", asyncHandler(async (req, res) => {
  const { moveTableBill } = require("./table-service");
  res.json(createApiResponse(await moveTableBill(req.user, req.params.storeId, req.params.id, req.body)));
}));

// POST /api/stores/:storeId/tables/:id/terminate-session
router.post("/:id/terminate-session", asyncHandler(async (req, res) => {
  const { terminateTableSession } = require("./table-service");
  const result = await terminateTableSession(req.user, req.params.storeId, req.params.id);
  res.json(createApiResponse(result));
}));

module.exports = router;
