import { Schema, model } from 'mongoose';

const productImageAssetSchema = new Schema({
  _id: { type: String, required: true },
  url: { type: String, required: true, unique: true },
  uploadedBy: { type: Schema.Types.ObjectId, required: true },
  state: { type: String, enum: ['Available', 'Removing', 'Removed'], default: 'Available' },
}, { timestamps: true });

export const ProductImageAsset = model('ProductImageAsset', productImageAssetSchema);
