import { Router } from "express";
import * as usersController from "./users.controller";
import { requireAuth } from "../../middleware/auth";

const router = Router();

router.post("/create", usersController.createUser);
router.get("/state", requireAuth, usersController.getUserState);
router.get("/is-admin", requireAuth, usersController.isAdmin);
router.post("/setup", requireAuth, usersController.completeSetup);

router.get(["/profile", "/profile/:key"], requireAuth, usersController.profile);
router.get("/name", requireAuth, usersController.checkName);
router.post("/rename", requireAuth, usersController.rename);

export default router;
