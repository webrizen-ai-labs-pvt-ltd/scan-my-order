/** For the download page on our website. What the PCs, their guests and our team use is in os-app.js. */
const express = require("express");
const { createApiResponse } = require("@smo/shared");
const { authenticate, authorizeRoles } = require("../../middleware/auth");
const { createHttpError } = require("../../middleware/error-handler");
const { rateLimit } = require("../../lib/rate-limit");
const { userRoles } = require("../../constants/roles");
const service = require("./windows-app-service");

const router = express.Router();
const send = (work) => async (req, res, next) => {
  try { res.set("Cache-Control", "no-store").json(createApiResponse(await work(req))); } catch (error) {
    next(error instanceof service.Refused ? createHttpError(error.status, error.message, { code: error.code }) : error);
  }
};
// Only the owner of a brand: a licence and its code belong to the business
const owner = [authenticate, authorizeRoles(userRoles.tenantAdmin), (req, _res, next) => {
  next(req.user.tenantId ? undefined : createHttpError(403, "This account has no restaurant."));
}];
const perBrand = (max, message) => rateLimit({ windowMs: 60 * 60 * 1000, max, keyFn: (req) => req.user.tenantId, message });

// GET /api/windows-app -> { version, size, notes, sha512 } or null
router.get("/", send(() => service.appInfo()));
// GET /api/windows-app/mine -> { paid, name, plan, paidUntil, licence }
router.get("/mine", ...owner, send((req) => service.status(req.user.tenantId)));
// POST /api/windows-app/code { replace } -> { code }, shown only this once
router.post("/code", ...owner, perBrand(10, "Too many new codes. Try again in an hour."), send((req) => service.code(req.user.tenantId, req.body?.replace === true)));
// POST /api/windows-app/download -> { url }, which works for a few minutes
router.post("/download", ...owner, perBrand(20, "Too many downloads. Try again in an hour."), send((req) => service.download(req.user.tenantId)));

module.exports = router;
