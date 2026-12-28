import balanceRoutes from "../balance/routes";
import { Router } from "express";
import * as adminController from "./admin.controller";
import { requireAuth } from "../../middleware/auth";
import { requireAdmin } from "../../middleware/admin";

const router = Router();

router.use("/balance", requireAuth, requireAdmin, balanceRoutes);
router.get("/users", requireAuth, requireAdmin, adminController.listUsers);
router.post("/users/:userId/reset", requireAuth, requireAdmin, adminController.resetUser);
router.delete("/users/:userId", requireAuth, requireAdmin, adminController.deleteUser);

export default router;
