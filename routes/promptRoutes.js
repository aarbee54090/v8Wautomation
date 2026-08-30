import express from "express";
import PromptSection from "../models/PromptSection.js";
import { buildPrompt } from "../prompt/systemPrompt.js";

const router = express.Router();

/**
 * promptRoutes.js
 * ---------------
 * Full CRUD for every AI prompt in the app, broken into editable
 * sections, filterable by `purpose` (conversation | intent_classifier
 * | vision_extract | vision_match). Sections with isLocked: true hold
 * the JSON-output-format contract downstream code parses — visible
 * here, but this API refuses to edit/delete them (see
 * services/promptBootstrap.js, the single source of truth for those).
 */

const VALID_PURPOSES = ["conversation", "intent_classifier", "vision_extract", "vision_match", "customization_interpret"];

// GET /api/prompt — list sections (optionally ?purpose= and/or ?category=)
router.get("/", async (req, res) => {
  try {
    const filter = {};
    if (req.query.purpose) filter.purpose = req.query.purpose;
    if (req.query.category) filter.category = req.query.category;
    const sections = await PromptSection.find(filter).sort({ order: 1 });
    res.json({ success: true, data: sections });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/prompt/preview?purpose=conversation — assembled prompt text
router.get("/preview", async (req, res) => {
  try {
    const purpose = VALID_PURPOSES.includes(req.query.purpose) ? req.query.purpose : "conversation";
    const text = await buildPrompt(purpose);
    res.json({ success: true, purpose, data: text });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/prompt/:id — get one section
router.get("/:id", async (req, res) => {
  try {
    const section = await PromptSection.findById(req.params.id);
    if (!section) return res.status(404).json({ success: false, message: "Section not found" });
    res.json({ success: true, data: section });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/prompt — create a new section (always unlocked)
router.post("/", async (req, res) => {
  try {
    const { key, purpose, category, title, content, order, isActive, keywords } = req.body;

    if (!key || !content) {
      return res.status(400).json({
        success: false,
        message: "key and content are required",
      });
    }
    if (purpose && !VALID_PURPOSES.includes(purpose)) {
      return res.status(400).json({ success: false, message: `purpose must be one of: ${VALID_PURPOSES.join(", ")}` });
    }

    const existing = await PromptSection.findOne({ key });
    if (existing) {
      return res.status(409).json({ success: false, message: `Section with key "${key}" already exists` });
    }

    const section = await PromptSection.create({
      key,
      purpose: purpose || "conversation",
      category: category || "custom",
      title: title ?? "",
      content,
      order: order ?? 0,
      isActive: isActive ?? true,
      isLocked: false, // never settable via the API
      keywords: keywords ?? [],
    });

    res.status(201).json({ success: true, data: section });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/prompt/:id — update a section (blocked for locked sections)
router.put("/:id", async (req, res) => {
  try {
    const existing = await PromptSection.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: "Section not found" });
    if (existing.isLocked) {
      return res.status(403).json({ success: false, message: "This section is locked (required for AI parsing) and cannot be edited" });
    }

    const { key, purpose, category, title, content, order, isActive, keywords } = req.body;

    const update = {};
    if (key !== undefined) update.key = key;
    if (purpose !== undefined) {
      if (!VALID_PURPOSES.includes(purpose)) {
        return res.status(400).json({ success: false, message: `purpose must be one of: ${VALID_PURPOSES.join(", ")}` });
      }
      update.purpose = purpose;
    }
    if (category !== undefined) update.category = category;
    if (title !== undefined) update.title = title;
    if (content !== undefined) update.content = content;
    if (order !== undefined) update.order = order;
    if (isActive !== undefined) update.isActive = isActive;
    if (keywords !== undefined) update.keywords = keywords;

    const section = await PromptSection.findByIdAndUpdate(req.params.id, update, {
      new: true,
      runValidators: true,
    });

    res.json({ success: true, data: section });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PATCH /api/prompt/:id/toggle — quick enable/disable (blocked for locked sections)
router.patch("/:id/toggle", async (req, res) => {
  try {
    const section = await PromptSection.findById(req.params.id);
    if (!section) return res.status(404).json({ success: false, message: "Section not found" });
    if (section.isLocked) {
      return res.status(403).json({ success: false, message: "This section is locked (required for AI parsing) and cannot be disabled" });
    }

    section.isActive = !section.isActive;
    await section.save();

    res.json({ success: true, data: section });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/prompt/reorder — bulk update order, e.g. after a frontend drag-and-drop
// Body: { order: [{ id, order }, { id, order }, ...] }
// Locked sections are silently skipped — their order is fixed (999, always last).
router.post("/reorder", async (req, res) => {
  try {
    const { order } = req.body;
    if (!Array.isArray(order)) {
      return res.status(400).json({ success: false, message: "order must be an array of { id, order }" });
    }

    const lockedIds = new Set(
      (await PromptSection.find({ isLocked: true }).select("_id")).map((s) => String(s._id))
    );

    const ops = order
      .filter(({ id }) => !lockedIds.has(String(id)))
      .map(({ id, order: newOrder }) => ({
        updateOne: { filter: { _id: id }, update: { $set: { order: newOrder } } },
      }));

    if (ops.length) await PromptSection.bulkWrite(ops);

    const sections = await PromptSection.find().sort({ order: 1 });
    res.json({ success: true, data: sections });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/prompt/:id — delete a section (blocked for locked sections)
router.delete("/:id", async (req, res) => {
  try {
    const existing = await PromptSection.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: "Section not found" });
    if (existing.isLocked) {
      return res.status(403).json({ success: false, message: "This section is locked (required for AI parsing) and cannot be deleted" });
    }

    await PromptSection.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: "Section deleted" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
