import express from "express";
import { toggleAutomation } from "../controllers/botController.js";



const router = express.Router();

router.post("/toggle", toggleAutomation);

export default router;

