import express from "express";
import { calculate } from "../controllers/pricingController.js";

const router = express.Router();

router.post("/calculate", calculate);

export default router;
