import express from "express";
import {
  createProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  getPriceByQty,
  getProductsForAI,
  addReferenceImage,
  removeReferenceImage,
} from "../controllers/productController.js";

const router = express.Router();

router.get("/for-ai",     getProductsForAI);   // must be before /:id
router.get("/",           getAllProducts);
router.get("/:id",        getProductById);
router.get("/:id/price",  getPriceByQty);
router.post("/",          createProduct);
router.patch("/:id",      updateProduct);
router.delete("/:id",     deleteProduct);
router.post("/:id/reference",             addReferenceImage);
router.delete("/:id/reference/:refId",    removeReferenceImage);

export default router;