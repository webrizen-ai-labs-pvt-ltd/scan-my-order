const express = require("express");
const cors = require("cors");
const compression = require("compression");
const { ASSET_ROUTES, createApiResponse } = require("@smo/shared");
const { sharedAssetsPath } = require("@smo/shared/node");
const apiRoutes = require("./routes/api-routes");
const { app: windowsApp } = require("./modules/windows-app/os-app");
const { errorHandler, notFoundHandler } = require("./middleware/error-handler");

const app = express();

// Before everything else: it reads request bodies its own way, and other websites may not call it
app.use("/os", windowsApp);
app.use(compression({
  filter: (req, res) => {
    if (req.headers["accept"] === "text/event-stream" || req.path.includes("/stream")) {
      return false;
    }
    return compression.filter(req, res);
  }
}));
app.use(cors());
app.use(express.json({
  // Room for a menu imported from a spreadsheet (up to 1,000 dishes); the default is 100 KB
  limit: "1mb",
  verify: (req, res, buf) => {
    req.rawBody = buf.toString('utf8');
  }
}));
app.use(ASSET_ROUTES.basePath, express.static(sharedAssetsPath));
app.use("/api", apiRoutes);

app.get("/", (_req, res) => {
  res.json(createApiResponse({
    message: "SMO backend is running",
    assetsBasePath: ASSET_ROUTES.basePath
  }));
});

app.get("/health", (_req, res) => {
  res.json({
    status: "ok"
  });
});

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
