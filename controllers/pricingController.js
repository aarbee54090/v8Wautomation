import { calculatePrice } from "../services/pricingCalculator.js";

// POST /api/pricing/calculate
// Body: { productId, quantity, addons: [{ addonId, qty }] }
export const calculate = async (req, res) => {
  try {
    const { productId, quantity, addons } = req.body;
    const result = await calculatePrice({ productId, quantity, addons });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
