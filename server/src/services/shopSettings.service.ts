import { ShopSettings, type ShopSettingsDoc } from '../models/ShopSettings.model.js';

/** Singleton settings document — upserted so it always exists after the first read. */
export async function getShopSettings(): Promise<ShopSettingsDoc> {
  const existing = await ShopSettings.findOne().sort({ _id: 1 }).lean<ShopSettingsDoc>();
  if (existing) return existing;
  const _id = '000000000000000000000001';
  try {
    return await ShopSettings.findOneAndUpdate({ _id }, { $setOnInsert: { deliveryChargeBdt: 60 } },
      { upsert: true, new: true }).lean<ShopSettingsDoc>().orFail();
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    return ShopSettings.findById(_id).lean<ShopSettingsDoc>().orFail();
  }
}

export async function updateShopSettings(updates: { deliveryChargeBdt?: number }): Promise<ShopSettingsDoc> {
  const { _id } = await getShopSettings();
  return ShopSettings.findByIdAndUpdate(_id, { $set: updates }, { new: true }).lean<ShopSettingsDoc>().orFail();
}
