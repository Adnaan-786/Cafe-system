import { CHANNEL_LIMITS, type ChannelOrderSubmission } from '../../shared/channel-orders';

export const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,100}$/;

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function text(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) return undefined;
  return value.trim() || null;
}

/** Fields a customer may send for each line. A price or a name is never among them. */
export function parseItems(value: unknown): ChannelOrderSubmission['items'] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > CHANNEL_LIMITS.items) {
    return null;
  }
  const items: ChannelOrderSubmission['items'] = [];
  for (const raw of value) {
    if (!isObject(raw)) return null;
    for (const key of Object.keys(raw)) {
      if (
        !['product_id', 'variant_id', 'quantity', 'special_instructions', 'addons'].includes(key)
      ) {
        return null;
      }
    }
    const quantity = raw.quantity;
    if (
      typeof raw.product_id !== 'string' ||
      !ID_PATTERN.test(raw.product_id) ||
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > CHANNEL_LIMITS.quantity
    ) {
      return null;
    }
    if (
      raw.variant_id != null &&
      (typeof raw.variant_id !== 'string' || !ID_PATTERN.test(raw.variant_id))
    ) {
      return null;
    }
    const instructions = text(raw.special_instructions, CHANNEL_LIMITS.text);
    if (instructions === undefined) return null;
    const addons: { id: string; quantity?: number }[] = [];
    if (raw.addons !== undefined) {
      if (!Array.isArray(raw.addons) || raw.addons.length > CHANNEL_LIMITS.addonsPerItem)
        return null;
      for (const addon of raw.addons) {
        if (!isObject(addon) || typeof addon.id !== 'string' || !ID_PATTERN.test(addon.id))
          return null;
        for (const key of Object.keys(addon)) if (key !== 'id' && key !== 'quantity') return null;
        const amount = addon.quantity ?? 1;
        if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > 99) {
          return null;
        }
        addons.push({ id: addon.id, quantity: amount });
      }
    }
    items.push({
      product_id: raw.product_id,
      variant_id: (raw.variant_id as string | null | undefined) ?? null,
      quantity,
      special_instructions: instructions,
      addons,
    });
  }
  return items;
}
