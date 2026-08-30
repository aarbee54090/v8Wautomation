import express from "express";
import {
  getAllAddons,
  getAddonById,
  createAddon,
  updateAddon,
  deleteAddon,
} from "../controllers/addonController.js";

const router = express.Router();

router.get("/",       getAllAddons);
router.get("/:id",    getAddonById);
router.post("/",      createAddon);
router.patch("/:id",  updateAddon);
router.delete("/:id", deleteAddon);

export default router;
