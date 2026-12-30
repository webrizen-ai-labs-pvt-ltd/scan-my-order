const { getPrismaClient } = require("../../lib/prisma");
const { createHttpError } = require("../../middleware/error-handler");
const { userRoles } = require("../../constants/roles");
const { storeTenantCache, publicMenuCache, staffMenuCache } = require("../../lib/cache");
const { SYSTEM_OPEN_CATEGORY_NAME } = require("./system-items");

// Helper to check if actor has access to modify a store's data
async function verifyStoreAccess(actor, storeId) {
  // Callers that act as the system must skip this check explicitly; a missing actor is never trusted
  if (!actor) throw createHttpError(401, "Authentication required");
  if (actor.role === userRoles.superAdmin) return;
  
  let tenantId = storeTenantCache.get(storeId);
  if (!tenantId) {
    const prisma = getPrismaClient();
    const store = await prisma.store.findUnique({
      where: { id: storeId },
      select: { tenantId: true }
    });
    if (!store) {
      throw createHttpError(404, "Store not found");
    }
    tenantId = store.tenantId;
    storeTenantCache.set(storeId, tenantId);
  }

  // Tenant Admin: must belong to the same tenant
  if (actor.role === userRoles.tenantAdmin) {
    if (tenantId !== actor.tenantId) {
      throw createHttpError(403, "Forbidden");
    }
    return;
  }
  
  // Store Manager: scoped to their assigned store; an unassigned manager covers the whole tenant
  if (actor.role === userRoles.storeManager) {
    if (actor.storeId === storeId || (!actor.storeId && actor.tenantId && actor.tenantId === tenantId)) {
      return;
    }
    throw createHttpError(403, "Forbidden");
  }

  // Cashier, Waiter, Kitchen Staff: access if assigned to store OR belonging to the store's tenant without conflicting store assignment
  if ([userRoles.cashier, userRoles.waiter, userRoles.kitchenStaff].includes(actor.role)) {
    if (actor.storeId === storeId || (!actor.storeId && actor.tenantId && actor.tenantId === tenantId)) {
      return;
    }
    throw createHttpError(403, "Forbidden");
  }
  
  throw createHttpError(403, "Forbidden");
}

function invalidateMenuCache(storeId) {
  if (storeId) {
    publicMenuCache.del(storeId);
    staffMenuCache.del(storeId);
  }
}

async function getFullMenu(actor, storeId) {
  // If actor is provided, do access check
  if (actor) await verifyStoreAccess(actor, storeId);
  
  const cached = staffMenuCache.get(storeId);
  if (cached) {
    return cached;
  }

  const prisma = getPrismaClient();
  // The system category holding the POS "open" dish is internal (custom dishes have their own button)
  const categories = await prisma.menuCategory.findMany({
    where: { storeId, name: { not: SYSTEM_OPEN_CATEGORY_NAME } },
    orderBy: { sortOrder: 'asc' },
    include: {
      items: {
        include: {
          recipe: { include: { rawMaterial: true } },
          modifierGroups: {
            include: {
              options: {
                include: { recipe: { include: { rawMaterial: true } } }
              }
            }
          }
        }
      }
    }
  });
  
  staffMenuCache.set(storeId, categories);
  return categories;
}

// Menu Categories
async function createCategory(actor, storeId, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const { name, description, sortOrder } = input;
  
  if (!name) throw createHttpError(400, "Category name is required");
  
  const created = await prisma.menuCategory.create({
    data: { storeId, name, description, sortOrder }
  });
  invalidateMenuCache(storeId);
  return created;
}

async function updateCategory(actor, storeId, id, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const { name, description, sortOrder } = input;
  
  const category = await prisma.menuCategory.findUnique({ where: { id } });
  if (!category || category.storeId !== storeId) throw createHttpError(404, "Category not found");
  
  const updated = await prisma.menuCategory.update({
    where: { id },
    data: { name, description, sortOrder }
  });
  invalidateMenuCache(storeId);
  return updated;
}

async function deleteCategory(actor, storeId, id) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const category = await prisma.menuCategory.findUnique({ where: { id } });
  if (!category || category.storeId !== storeId) throw createHttpError(404, "Category not found");
  
  const deleted = await prisma.menuCategory.delete({ where: { id } });
  invalidateMenuCache(storeId);
  return deleted;
}

// Menu Items
/** An optional http(s) video link for a dish; '' clears it */
function cleanVideoUrl(value) {
  if (value === undefined) return undefined;
  const url = String(value || '').trim();
  if (!url) return null;
  if (url.length > 500 || !/^https?:\/\/\S+$/i.test(url)) {
    throw createHttpError(400, "The video link must be a full web address starting with https://");
  }
  return url;
}

/** An optional POS short code: letters and digits, up to 10 (stored upper-case) */
function cleanShortCode(value) {
  if (value === undefined) return undefined;
  const code = String(value || '').trim().toUpperCase();
  if (!code) return null;
  if (!/^[A-Z0-9]{1,10}$/.test(code)) throw createHttpError(400, "Short codes use letters and numbers only (up to 10)");
  return code;
}

async function createMenuItem(actor, storeId, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const { categoryId, name, description, price, image, dietary, spiceLevel } = input;
  const videoUrl = cleanVideoUrl(input.videoUrl);
  if (videoUrl) await require("../billing/entitlements-service").assertStoreFeature(storeId, "ITEM_VIDEOS");
  const shortCode = cleanShortCode(input.shortCode);
  
  if (!categoryId || !name || price == null) {
    throw createHttpError(400, "categoryId, name, and price are required");
  }
  
  // Verify category belongs to store
  const category = await prisma.menuCategory.findUnique({ where: { id: categoryId } });
  if (!category || category.storeId !== storeId) {
    throw createHttpError(404, "MenuCategory not found for this store");
  }
  
  const created = await prisma.menuItem.create({
    data: {
      storeId,
      categoryId,
      name,
      description,
      price,
      image,
      videoUrl,
      shortCode,
      dietary,
      spiceLevel,
      isPackaged: input.isPackaged === true,
      specialOnly: input.specialOnly === true
    }
  });
  invalidateMenuCache(storeId);
  return created;
}

async function updateMenuItem(actor, storeId, id, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const { categoryId, name, description, price, image, dietary, spiceLevel, isManuallyDisabled } = input;
  const videoUrl = cleanVideoUrl(input.videoUrl);
  if (videoUrl) await require("../billing/entitlements-service").assertStoreFeature(storeId, "ITEM_VIDEOS");
  const shortCode = cleanShortCode(input.shortCode);
  
  const item = await prisma.menuItem.findUnique({ where: { id } });
  if (!item || item.storeId !== storeId) throw createHttpError(404, "MenuItem not found");
  
  if (categoryId) {
    const category = await prisma.menuCategory.findUnique({ where: { id: categoryId } });
    if (!category || category.storeId !== storeId) throw createHttpError(404, "MenuCategory not found");
  }
  
  const updated = await prisma.menuItem.update({
    where: { id },
    data: {
      categoryId, name, description, price, image, videoUrl, shortCode, dietary, spiceLevel, isManuallyDisabled,
      isPackaged: typeof input.isPackaged === 'boolean' ? input.isPackaged : undefined,
      specialOnly: typeof input.specialOnly === 'boolean' ? input.specialOnly : undefined
    }
  });
  invalidateMenuCache(storeId);
  return updated;
}

/**
 * Puts a dish back on sale or marks it sold out (the kitchen's "Mark as sold out" sets the same flag).
 * A dish whose ingredients ran out in Inventory stays unavailable until it's restocked.
 */
async function setMenuItemAvailability(actor, storeId, id, available) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();

  const item = await prisma.menuItem.findUnique({ where: { id } });
  if (!item || item.storeId !== storeId) throw createHttpError(404, "MenuItem not found");

  const updated = await prisma.menuItem.update({
    where: { id },
    data: { isManuallyDisabled: !available },
    select: { id: true, name: true, isManuallyDisabled: true, isSystemDisabled: true }
  });
  invalidateMenuCache(storeId);
  const { broadcastToStore } = require("../orders/sse-service");
  broadcastToStore(storeId, "MENU_ITEM_AVAILABILITY", updated);
  return updated;
}

async function deleteMenuItem(actor, storeId, id) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const item = await prisma.menuItem.findUnique({ where: { id } });
  if (!item || item.storeId !== storeId) throw createHttpError(404, "MenuItem not found");
  
  const deleted = await prisma.menuItem.delete({ where: { id } });
  invalidateMenuCache(storeId);
  return deleted;
}

// Modifier Groups
async function createModifierGroup(actor, storeId, itemId, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  // Verify item belongs to store
  const item = await prisma.menuItem.findUnique({ where: { id: itemId } });
  if (!item || item.storeId !== storeId) {
    throw createHttpError(404, "MenuItem not found for this store");
  }
  
  const { name, isRequired, minSelections, maxSelections } = input;
  
  if (!name) throw createHttpError(400, "Group name is required");
  
  const created = await prisma.menuModifierGroup.create({
    data: {
      menuItemId: itemId,
      name,
      isRequired,
      minSelections,
      maxSelections
    }
  });
  invalidateMenuCache(storeId);
  return created;
}

async function updateModifierGroup(actor, storeId, id, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const group = await prisma.menuModifierGroup.findUnique({ 
    where: { id }, include: { menuItem: true } 
  });
  if (!group || group.menuItem.storeId !== storeId) throw createHttpError(404, "Modifier group not found");
  
  const { name, isRequired, minSelections, maxSelections } = input;
  const updated = await prisma.menuModifierGroup.update({
    where: { id },
    data: { name, isRequired, minSelections, maxSelections }
  });
  invalidateMenuCache(storeId);
  return updated;
}

async function deleteModifierGroup(actor, storeId, id) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const group = await prisma.menuModifierGroup.findUnique({ 
    where: { id }, include: { menuItem: true } 
  });
  if (!group || group.menuItem.storeId !== storeId) throw createHttpError(404, "Modifier group not found");
  
  const deleted = await prisma.menuModifierGroup.delete({ where: { id } });
  invalidateMenuCache(storeId);
  return deleted;
}

// Modifier Options
async function createModifierOption(actor, storeId, groupId, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  // Verify group -> item -> store
  const group = await prisma.menuModifierGroup.findUnique({ 
    where: { id: groupId },
    include: { menuItem: true }
  });
  
  if (!group || group.menuItem.storeId !== storeId) {
    throw createHttpError(404, "MenuModifierGroup not found for this store");
  }
  
  const { name, price } = input;
  
  if (!name) throw createHttpError(400, "Option name is required");
  
  const created = await prisma.menuModifierOption.create({
    data: {
      groupId,
      name,
      price
    }
  });
  invalidateMenuCache(storeId);
  return created;
}

async function updateModifierOption(actor, storeId, id, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const option = await prisma.menuModifierOption.findUnique({ 
    where: { id }, include: { group: { include: { menuItem: true } } } 
  });
  if (!option || option.group.menuItem.storeId !== storeId) throw createHttpError(404, "Modifier option not found");
  
  const { name, price } = input;
  const updated = await prisma.menuModifierOption.update({
    where: { id },
    data: { name, price }
  });
  invalidateMenuCache(storeId);
  return updated;
}

async function deleteModifierOption(actor, storeId, id) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const option = await prisma.menuModifierOption.findUnique({ 
    where: { id }, include: { group: { include: { menuItem: true } } } 
  });
  if (!option || option.group.menuItem.storeId !== storeId) throw createHttpError(404, "Modifier option not found");
  
  const deleted = await prisma.menuModifierOption.delete({ where: { id } });
  invalidateMenuCache(storeId);
  return deleted;
}

module.exports = {
  getFullMenu,
  createCategory, updateCategory, deleteCategory,
  createMenuItem, updateMenuItem, deleteMenuItem, setMenuItemAvailability,
  createModifierGroup, updateModifierGroup, deleteModifierGroup,
  createModifierOption, updateModifierOption, deleteModifierOption,
  verifyStoreAccess
};
