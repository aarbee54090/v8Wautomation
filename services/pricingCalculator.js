import Product from "../models/Product.js";
import AddonItem from "../models/AddonItem.js";

/**
 * pricingCalculator.js
 * --------------------
 * The single source of truth for a final order price. Pure calculation,
 * no AI involved — looks up the exact pricing tier for the given
 * quantity and sums exact add-on prices, instead of the AI estimating
 * from a text table (the old, unreliable approach).
 *
 * calculatePrice({
 *   productId,        // the base package (e.g. Standard Jersey Package)
 *   quantity,         // jersey quantity
 *   addons: [
 *     { addonId, qty },  // qty optional for per_piece addons — defaults
 *                        // to `quantity`; required for per_item addons
 *   ],
 * })
 *
 * Returns:
 *   {
 *     product: { id, name, category },
 *     quantity,
 *     basePricePerPiece,
 *     baseSubtotal,
 *     addons: [{ name, unit, price, qty, subtotal }],
 *     addonsTotal,
 *     grandTotal,
 *   }
 * Throws a descriptive Error if the product/tier/addon can't be resolved
 * — never silently returns a wrong or zero price.
 */
export const calculatePrice = async ({ productId, quantity, addons = [] }) => {
  if (!productId) throw new Error("productId is required");
  if (!quantity || quantity < 1) throw new Error("quantity must be a positive number");

  const product = await Product.findById(productId).select("name category pricingTiers isActive");
  if (!product) throw new Error("Product not found");
  if (!product.isActive) throw new Error(`"${product.name}" is not currently active`);

  const tier = (product.pricingTiers || []).find((t) => quantity >= t.qtyMin && quantity <= t.qtyMax);
  if (!tier) {
    const ranges = (product.pricingTiers || []).map((t) => `${t.qtyMin}-${t.qtyMax}`).join(", ");
    throw new Error(
      `No pricing tier covers ${quantity} pcs for "${product.name}"` +
      (ranges ? ` (available ranges: ${ranges})` : " (no pricing tiers configured)")
    );
  }

  const basePricePerPiece = tier.pricePerPce;
  const baseSubtotal = basePricePerPiece * quantity;

  const addonBreakdown = [];
  let addonsTotal = 0;

  for (const { addonId, qty } of addons) {
    if (!addonId) continue;

    const addon = await AddonItem.findById(addonId).select("name price unit isActive");
    if (!addon) throw new Error(`Addon ${addonId} not found`);
    if (!addon.isActive) throw new Error(`"${addon.name}" is not currently active`);

    const effectiveQty = addon.unit === "per_piece" ? (qty ?? quantity) : qty;
    if (!effectiveQty || effectiveQty < 1) {
      throw new Error(`"${addon.name}" is a per-item addon and needs its own quantity`);
    }

    const subtotal = addon.price * effectiveQty;
    addonBreakdown.push({ name: addon.name, unit: addon.unit, price: addon.price, qty: effectiveQty, subtotal });
    addonsTotal += subtotal;
  }

  return {
    product: { id: product._id, name: product.name, category: product.category },
    quantity,
    basePricePerPiece,
    baseSubtotal,
    addons: addonBreakdown,
    addonsTotal,
    grandTotal: baseSubtotal + addonsTotal,
  };
};
