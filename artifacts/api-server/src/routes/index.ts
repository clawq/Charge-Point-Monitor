import { Router, type IRouter } from "express";
import authRouter from "./auth.js";
import healthRouter from "./health.js";
import chargersRouter from "./chargers.js";
import bessRouter from "./bess.js";
import logsRouter from "./logs.js";
import simulateRouter from "./simulate.js";
import { requireAuth } from "../middleware/auth.js";

const router: IRouter = Router();

router.use(authRouter);
router.use(healthRouter);

router.use(requireAuth);
router.use(chargersRouter);
router.use(bessRouter);
router.use(logsRouter);
router.use(simulateRouter);

export default router;
