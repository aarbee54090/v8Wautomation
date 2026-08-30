import express from "express";
import MediaCategory from "../models/MediaCategory.js";
import { clearMediaCache } from "../services/mediaService.js";

const router = express.Router();

// GET /api/media — list all categories
router.get("/", async (req, res) => {
  const items = await MediaCategory.find().sort({ category: 1 });
  res.json({ success: true, data: items });
});

// GET /api/media/:category — get one
router.get("/:category", async (req, res) => {
  const item = await MediaCategory.findOne({ category: req.params.category.toLowerCase() });
  if (!item) return res.status(404).json({ success: false, message: "Not found" });
  res.json({ success: true, data: item });
});

// POST /api/media — create a new category
// Body: { "category": "football", "caption": "...", "images": [...], "categoryWords": [...] }
router.post("/", async (req, res) => {
  try {
    const { category, caption, images, categoryWords, isActive } = req.body;
    if (!category) {
      return res.status(400).json({ success: false, message: "category is required" });
    }

    const created = await MediaCategory.create({
      category,
      caption: caption ?? "",
      images: images ?? [],
      categoryWords: categoryWords ?? [],
      isActive: isActive ?? true,
    });

    clearMediaCache();
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ success: false, message: `Category "${req.body.category}" already exists` });
    }
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/media/:category — replace caption/images/categoryWords (full update)
// Body: { "caption": "...", "images": [...], "categoryWords": [...] }
router.put("/:category", async (req, res) => {
  try {
    const { caption, images, categoryWords, isActive } = req.body;
    const update = {};
    if (caption !== undefined) update.caption = caption;
    if (images !== undefined) update.images = images;
    if (categoryWords !== undefined) update.categoryWords = categoryWords;
    if (isActive !== undefined) update.isActive = isActive;

    const updated = await MediaCategory.findOneAndUpdate(
      { category: req.params.category.toLowerCase() },
      update,
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(404).json({ success: false, message: "Not found" });

    clearMediaCache();
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/media/:category/images — add one image URL
// Body: { "url": "https://..." }
router.post("/:category/images", async (req, res) => {
  try {
    const { url } = req.body;
    if (!url) return res.status(400).json({ success: false, message: "url is required" });

    const updated = await MediaCategory.findOneAndUpdate(
      { category: req.params.category.toLowerCase() },
      { $push: { images: url } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ success: false, message: "Category not found" });

    clearMediaCache();
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/media/:category/images/:index — remove one image by array index
router.delete("/:category/images/:index", async (req, res) => {
  try {
    const index = parseInt(req.params.index, 10);
    const item = await MediaCategory.findOne({ category: req.params.category.toLowerCase() });
    if (!item) return res.status(404).json({ success: false, message: "Not found" });
    if (isNaN(index) || index < 0 || index >= item.images.length) {
      return res.status(400).json({ success: false, message: "Invalid image index" });
    }

    item.images.splice(index, 1);
    await item.save();

    clearMediaCache();
    res.json({ success: true, data: item });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/media/:category/words — add one routing word to this category
// Body: { "word": "printing sample" }
router.post("/:category/words", async (req, res) => {
  try {
    const { word } = req.body;
    if (!word) return res.status(400).json({ success: false, message: "word is required" });

    const updated = await MediaCategory.findOneAndUpdate(
      { category: req.params.category.toLowerCase() },
      { $addToSet: { categoryWords: word.toLowerCase().trim() } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ success: false, message: "Category not found" });

    clearMediaCache();
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/media/:category/words/:word — remove one routing word
router.delete("/:category/words/:word", async (req, res) => {
  const updated = await MediaCategory.findOneAndUpdate(
    { category: req.params.category.toLowerCase() },
    { $pull: { categoryWords: req.params.word.toLowerCase().trim() } },
    { new: true }
  );
  if (!updated) return res.status(404).json({ success: false, message: "Not found" });
  clearMediaCache();
  res.json({ success: true, data: updated });
});

// PATCH /api/media/:category/toggle — enable/disable without deleting
router.patch("/:category/toggle", async (req, res) => {
  const item = await MediaCategory.findOne({ category: req.params.category.toLowerCase() });
  if (!item) return res.status(404).json({ success: false, message: "Not found" });
  item.isActive = !item.isActive;
  await item.save();
  clearMediaCache();
  res.json({ success: true, data: item });
});

// DELETE /api/media/:category — delete whole category
router.delete("/:category", async (req, res) => {
  const deleted = await MediaCategory.findOneAndDelete({ category: req.params.category.toLowerCase() });
  if (!deleted) return res.status(404).json({ success: false, message: "Not found" });
  clearMediaCache();
  res.json({ success: true, message: "Deleted" });
});

export default router;
