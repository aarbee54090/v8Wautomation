import AddonItem from "../models/AddonItem.js";

// GET /api/addons
export const getAllAddons = async (req, res) => {
  try {
    const { activeOnly } = req.query;
    const filter = {};
    if (activeOnly === "true") filter.isActive = true;

    const addons = await AddonItem.find(filter).sort({ createdAt: -1 });
    res.json({ success: true, count: addons.length, data: addons });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/addons/:id
export const getAddonById = async (req, res) => {
  try {
    const addon = await AddonItem.findById(req.params.id);
    if (!addon) return res.status(404).json({ success: false, message: "Addon not found" });
    res.json({ success: true, data: addon });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/addons
export const createAddon = async (req, res) => {
  try {
    const { name, price, unit, category, description, rules, isActive } = req.body;

    if (!name || price === undefined || price === null) {
      return res.status(400).json({ success: false, message: "name and price are required" });
    }
    if (typeof price !== "number" || price < 0) {
      return res.status(400).json({ success: false, message: "price must be a non-negative number" });
    }

    const addon = await AddonItem.create({
      name,
      price,
      unit: unit || "per_piece",
      category: category || "",
      description: description || "",
      rules: rules || [],
      isActive: isActive ?? true,
    });

    res.status(201).json({ success: true, data: addon });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PATCH /api/addons/:id
export const updateAddon = async (req, res) => {
  try {
    const { name, price, unit, category, description, rules, isActive } = req.body;

    if (price !== undefined && (typeof price !== "number" || price < 0)) {
      return res.status(400).json({ success: false, message: "price must be a non-negative number" });
    }

    const update = {};
    if (name !== undefined) update.name = name;
    if (price !== undefined) update.price = price;
    if (unit !== undefined) update.unit = unit;
    if (category !== undefined) update.category = category;
    if (description !== undefined) update.description = description;
    if (rules !== undefined) update.rules = rules;
    if (isActive !== undefined) update.isActive = isActive;

    const addon = await AddonItem.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
    if (!addon) return res.status(404).json({ success: false, message: "Addon not found" });

    res.json({ success: true, data: addon });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// DELETE /api/addons/:id
export const deleteAddon = async (req, res) => {
  try {
    const addon = await AddonItem.findByIdAndDelete(req.params.id);
    if (!addon) return res.status(404).json({ success: false, message: "Addon not found" });
    res.json({ success: true, message: "Addon deleted" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};