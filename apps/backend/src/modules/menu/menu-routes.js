const express = require("express");
const { createApiResponse } = require("@smo/shared");
const { asyncHandler } = require("../../middleware/async-handler");
const { authenticate } = require("../../middleware/auth");
const {
  getFullMenu,
  createCategory, updateCategory, deleteCategory,
  createMenuItem, updateMenuItem, deleteMenuItem, setMenuItemAvailability,
  createModifierGroup, updateModifierGroup, deleteModifierGroup,
  createModifierOption, updateModifierOption, deleteModifierOption
} = require("./menu-service");
const { searchCatalogDishes, listCatalogRegions } = require("./menu-catalog-service");
const { importMenu } = require("./menu-import-service");
const special = require("./special-menu-service");

const router = express.Router({ mergeParams: true });

// All menu routes require authentication (Admin/Staff)
router.use(authenticate);

// GET /api/stores/:storeId/menu        the normal menu, for editing it
// GET /api/stores/:storeId/menu?live=1  what is sold right now, for taking orders (a special menu may be on)
router.get("/", asyncHandler(async (req, res) => {
  const result = await getFullMenu(req.user, req.params.storeId);
  if (!req.query.live) return res.json(createApiResponse(result));
  const { categories, info } = await special.menuNow(req.params.storeId, result);
  res.json(createApiResponse(categories, info));
}));

// Special menus (New Year, happy hour): temporary prices on top of the normal menu
router.get("/special", asyncHandler(async (req, res) => {
  res.json(createApiResponse(await special.listSpecialMenus(req.user, req.params.storeId)));
}));
router.post("/special", asyncHandler(async (req, res) => {
  res.status(201).json(createApiResponse(await special.createSpecialMenu(req.user, req.params.storeId, req.body)));
}));
router.put("/special/:id", asyncHandler(async (req, res) => {
  res.json(createApiResponse(await special.updateSpecialMenu(req.user, req.params.storeId, req.params.id, req.body)));
}));
// PATCH { isEnabled: boolean }
router.patch("/special/:id", asyncHandler(async (req, res) => {
  res.json(createApiResponse(await special.switchSpecialMenu(req.user, req.params.storeId, req.params.id, req.body?.isEnabled === true)));
}));
router.post("/special/:id/top", asyncHandler(async (req, res) => {
  res.json(createApiResponse(await special.moveToTop(req.user, req.params.storeId, req.params.id)));
}));
router.post("/special/:id/copy", asyncHandler(async (req, res) => {
  res.status(201).json(createApiResponse(await special.copySpecialMenu(req.user, req.params.storeId, req.params.id)));
}));
router.delete("/special/:id", asyncHandler(async (req, res) => {
  res.json(createApiResponse(await special.deleteSpecialMenu(req.user, req.params.storeId, req.params.id)));
}));

// GET /api/stores/:storeId/menu/catalog/dishes?q=&region=&course=&diet=&cursor=  (Smart Menu Builder, via Chronon)
router.get("/catalog/dishes", asyncHandler(async (req, res) => {
  const result = await searchCatalogDishes(req.user, req.params.storeId, req.query);
  res.json(createApiResponse(result));
}));

// GET /api/stores/:storeId/menu/catalog/regions
router.get("/catalog/regions", asyncHandler(async (req, res) => {
  const result = await listCatalogRegions(req.user, req.params.storeId);
  res.json(createApiResponse(result));
}));

// POST /api/stores/:storeId/menu/import  { rows, updateExisting, dryRun }  (menu from a spreadsheet)
router.post("/import", asyncHandler(async (req, res) => {
  const result = await importMenu(req.user, req.params.storeId, req.body);
  res.json(createApiResponse(result));
}));

// POST /api/stores/:storeId/menu/categories
router.post("/categories", asyncHandler(async (req, res) => {
  const result = await createCategory(req.user, req.params.storeId, req.body);
  res.status(201).json(createApiResponse(result));
}));

// PUT /api/stores/:storeId/menu/categories/:id
router.put("/categories/:id", asyncHandler(async (req, res) => {
  const result = await updateCategory(req.user, req.params.storeId, req.params.id, req.body);
  res.json(createApiResponse(result));
}));

// DELETE /api/stores/:storeId/menu/categories/:id
router.delete("/categories/:id", asyncHandler(async (req, res) => {
  const result = await deleteCategory(req.user, req.params.storeId, req.params.id);
  res.json(createApiResponse(result));
}));

// POST /api/stores/:storeId/menu/items
router.post("/items", asyncHandler(async (req, res) => {
  const result = await createMenuItem(req.user, req.params.storeId, req.body);
  res.status(201).json(createApiResponse(result));
}));

// PUT /api/stores/:storeId/menu/items/:id
router.put("/items/:id", asyncHandler(async (req, res) => {
  const result = await updateMenuItem(req.user, req.params.storeId, req.params.id, req.body);
  res.json(createApiResponse(result));
}));

// PATCH /api/stores/:storeId/menu/items/:id/availability  { available: boolean }
router.patch("/items/:id/availability", asyncHandler(async (req, res) => {
  const result = await setMenuItemAvailability(req.user, req.params.storeId, req.params.id, Boolean(req.body?.available));
  res.json(createApiResponse(result));
}));

// DELETE /api/stores/:storeId/menu/items/:id
router.delete("/items/:id", asyncHandler(async (req, res) => {
  const result = await deleteMenuItem(req.user, req.params.storeId, req.params.id);
  res.json(createApiResponse(result));
}));

// POST /api/stores/:storeId/menu/items/:itemId/modifier-groups
router.post("/items/:itemId/modifier-groups", asyncHandler(async (req, res) => {
  const result = await createModifierGroup(req.user, req.params.storeId, req.params.itemId, req.body);
  res.status(201).json(createApiResponse(result));
}));

// PUT /api/stores/:storeId/menu/modifier-groups/:id
router.put("/modifier-groups/:id", asyncHandler(async (req, res) => {
  const result = await updateModifierGroup(req.user, req.params.storeId, req.params.id, req.body);
  res.json(createApiResponse(result));
}));

// DELETE /api/stores/:storeId/menu/modifier-groups/:id
router.delete("/modifier-groups/:id", asyncHandler(async (req, res) => {
  const result = await deleteModifierGroup(req.user, req.params.storeId, req.params.id);
  res.json(createApiResponse(result));
}));

// POST /api/stores/:storeId/menu/modifier-groups/:groupId/options
router.post("/modifier-groups/:groupId/options", asyncHandler(async (req, res) => {
  const result = await createModifierOption(req.user, req.params.storeId, req.params.groupId, req.body);
  res.status(201).json(createApiResponse(result));
}));

// PUT /api/stores/:storeId/menu/modifier-options/:id
router.put("/modifier-options/:id", asyncHandler(async (req, res) => {
  const result = await updateModifierOption(req.user, req.params.storeId, req.params.id, req.body);
  res.json(createApiResponse(result));
}));

// DELETE /api/stores/:storeId/menu/modifier-options/:id
router.delete("/modifier-options/:id", asyncHandler(async (req, res) => {
  const result = await deleteModifierOption(req.user, req.params.storeId, req.params.id);
  res.json(createApiResponse(result));
}));

module.exports = router;
