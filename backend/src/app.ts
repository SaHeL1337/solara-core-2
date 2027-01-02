import { ready, version } from "./modules/admin/deployments";
import chronicle from "./modules/chronicle/routes";
import empireRoutes from "./modules/empire/empire.routes";
import express from "express";
import buildingsRoutes from "./modules/buildings/buildings.routes";
import usersRoutes from "./modules/users/users.routes";
import planetsRoutes from "./modules/planets/planets.routes";
import mapRoutes from "./modules/map/map.routes";
import shipsRoutes from "./modules/ships/ships.routes";
import fleetRoutes from "./modules/fleet/fleet.routes";
import messagesRoutes from "./modules/messages/messages.routes";
import statisticsRoutes from "./modules/statistics/statistics.routes";
import adminRoutes from "./modules/admin/admin.routes";
import tagsRoutes from "./modules/tags/tags.routes";
import templatesRoutes from "./modules/templates/templates.routes";
import tradingRoutes from "./modules/trading/trading.routes";
import techtreeRoutes from "./modules/techtree/techtree.routes";
import conquestRoutes from "./modules/conquest/conquest.routes";

const app = express();
app.disable("x-powered-by");

app.use(
  express.json({
    limit: "2mb",
    verify: (req, res, buf) => {
      (req as any).rawBody = buf.toString();
    },
  }),
);

app.use("/api/chronicle", chronicle);
app.use("/api/empire", empireRoutes);
app.use("/api/buildings", buildingsRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/planets", planetsRoutes);
app.use("/api/map", mapRoutes);
app.use("/api/ships", shipsRoutes);
app.use("/api/fleet", fleetRoutes);
app.use("/api/messages", messagesRoutes);
app.use("/api/statistics", statisticsRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/tags", tagsRoutes);
app.use("/api/templates", templatesRoutes);
app.use("/api/trading", tradingRoutes);
app.use("/api/techtree", techtreeRoutes);
app.use("/api/conquest", conquestRoutes);

app.get("/api/version", version);
app.get("/api/ready", ready);

// Public route
app.get("/api/health", (req, res) => {
  res.send("OK");
});

export default app;
