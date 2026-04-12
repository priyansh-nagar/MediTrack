import { Router, type IRouter } from "express";
import healthRouter from "./health";
import patientsRouter from "./patients";
import reportsRouter from "./reports";
import testResultsRouter from "./test-results";
import uploadRouter from "./upload";
import shareRouter from "./share";

const router: IRouter = Router();

router.use(healthRouter);
router.use(patientsRouter);
router.use(reportsRouter);
router.use(testResultsRouter);
router.use(uploadRouter);
router.use(shareRouter);

export default router;
