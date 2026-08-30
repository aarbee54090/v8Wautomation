import Product from "../models/Product.js";

// ── CREATE ────────────────────────────────────────────────────────────
// POST /api/products
export const createProduct = async (req, res) => {
  try {
    const { name, description, category, pricingTiers, rules } = req.body;

    if (!name || !description || !category) {
      return res.status(400).json({
        success: false,
        message: "Required fields: name, description, category",
      });
    }

    const product = await Product.create({
      name,
      description,
      category,
      pricingTiers: pricingTiers || [],
      rules: rules || [],
    });

    res.status(201).json({ success: true, data: product });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── GET ALL ───────────────────────────────────────────────────────────
// GET /api/products
// GET /api/products?category=Full Sublimation
// GET /api/products?search=jersey
export const getAllProducts = async (req, res) => {
  try {
    const { category, search, activeOnly } = req.query;
    const filter = {};

    if (category) filter.category = new RegExp(category, "i");
    if (activeOnly === "true") filter.isActive = true;
    if (search) filter.$text = { $search: search };

    // Aggregation: keep only the FIRST reference image (thumbnail) per
    // product to keep the response light, but still return the TRUE
    // total count separately (referenceImageCount) so badges stay accurate.
    const pipeline = [
      { $match: filter },
      {
        $addFields: {
          referenceImageCount: { $size: { $ifNull: ["$referenceImages", []] } },
          referenceImages: { $slice: [{ $ifNull: ["$referenceImages", []] }, 1] },
        },
      },
      { $sort: { createdAt: -1 } },
      {
        $project: {
          name: 1, description: 1, category: 1, pricingTiers: 1, isActive: 1,
          rules: 1, referenceImages: 1, referenceImageCount: 1, createdAt: 1,
        },
      },
    ];

    const products = await Product.aggregate(pipeline);

    res.json({ success: true, count: products.length, data: products });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── GET ONE ───────────────────────────────────────────────────────────
// GET /api/products/:id
export const getProductById = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }
    res.json({ success: true, data: product });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── UPDATE ────────────────────────────────────────────────────────────
// PATCH /api/products/:id
export const updateProduct = async (req, res) => {
  try {
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true, runValidators: true }
    );

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    res.json({ success: true, data: product });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── DELETE ────────────────────────────────────────────────────────────
// DELETE /api/products/:id
export const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }
    res.json({ success: true, message: "Product deleted" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── GET PRICE BY QUANTITY ─────────────────────────────────────────────
// GET /api/products/:id/price?qty=15
export const getPriceByQty = async (req, res) => {
  try {
    const { qty } = req.query;
    if (!qty) {
      return res.status(400).json({ success: false, message: "qty is required" });
    }

    const quantity = parseInt(qty);
    const product = await Product.findById(req.params.id).select("name category pricingTiers");

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const tier = product.pricingTiers.find(
      (t) => quantity >= t.qtyMin && quantity <= t.qtyMax
    );

    if (!tier) {
      return res.status(404).json({
        success: false,
        message: `No pricing found for quantity ${quantity}`,
        availableTiers: product.pricingTiers,
      });
    }

    res.json({
      success: true,
      product: product.name,
      category: product.category,
      quantity,
      pricePerPce: tier.pricePerPce,
      totalPrice: tier.pricePerPce * quantity,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── GET ALL PRODUCTS FOR AI ─────────────────────────────────────────
// GET /api/products/for-ai
// Used internally by aiService to match customer images
export const getProductsForAI = async (req, res) => {
  try {
    const products = await Product.find({ isActive: true }).select(
      "name description category pricingTiers"
    );
    res.json({ success: true, data: products });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── ADD REFERENCE IMAGE ────────────────────────────────────────────────
// POST /api/products/:id/reference
export const addReferenceImage = async (req, res) => {
  try {
    const { label, base64, mimeType } = req.body;
    if (!base64) {
      return res.status(400).json({ success: false, message: "base64 is required" });
    }

    // Safety net — the frontend already compresses images before upload
    // (typically ~100-300KB), so this should only ever trip on unusual
    // cases. MongoDB's hard per-document limit is 16MB, and a product can
    // hold several reference images, so keep well clear of that.
    const sizeBytes = Buffer.byteLength(base64, "base64");
    const MAX_BYTES = 3 * 1024 * 1024; // 3MB
    if (sizeBytes > MAX_BYTES) {
      return res.status(413).json({
        success: false,
        message: `Image too large (${(sizeBytes / 1024 / 1024).toFixed(1)}MB) — please use a smaller photo, max 3MB.`,
      });
    }

    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { $push: { referenceImages: { label, base64, mimeType: mimeType || "image/jpeg" } } },
      { new: true }
    ).select("-referenceImages.base64");

    if (!product) return res.status(404).json({ success: false, message: "Product not found" });

    res.json({ success: true, message: "Reference image added", totalRefs: product.referenceImages.length });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── REMOVE REFERENCE IMAGE ──────────────────────────────────────────────
// DELETE /api/products/:id/reference/:refId
export const removeReferenceImage = async (req, res) => {
  try {
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { $pull: { referenceImages: { _id: req.params.refId } } },
      { new: true }
    ).select("-referenceImages.base64");

    if (!product) return res.status(404).json({ success: false, message: "Product not found" });

    res.json({ success: true, message: "Reference image removed", totalRefs: product.referenceImages.length });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};