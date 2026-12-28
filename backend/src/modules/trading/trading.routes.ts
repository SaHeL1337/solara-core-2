import freight from "../freight/routes";
import { Router } from "express";
import * as tradingController from "./trading.controller";
import { requireAuth } from "../../middleware/auth";

const router = Router();

router.use(requireAuth);
router.use("/freight", freight);

router.get("/", tradingController.getTradingState);
router.post("/flux", tradingController.tradeForFlux);

export default router;
