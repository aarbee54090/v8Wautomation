import express from "express";
import {
  addCorrection,
  getAllCorrections,
  deleteCorrection,
} from "../controllers/correctionController.js";

const router = express.Router();

router.post("/save", addCorrection);       // save a new correction
router.get("/",      getAllCorrections);    // list all corrections
router.delete("/:id", deleteCorrection);   // delete a correction

export default router;