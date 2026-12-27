import { ProductImageAsset } from '../models/ProductImageAsset.model.js';
import { Product, type ProductDoc } from '../models/Product.model.js';
import { Order } from '../models/Order.model.js';
import { AppError } from '../errors/AppError.js';
import { BadRequest, Conflict, NotFound } from '../errors/httpErrors.js';
import { ERROR_CODES } from '../config/constants.js';
import { env } from '../config/env.js';
import { confirmImageRemoval, uploadImageBuffer } from '../utils/cloudinary.js';
import { withOperationGuard } from './operationGuard.service.js';

export const withProductImages = <T>(run: () => Promise<T>) => withOperationGuard('shop:product-images', run);

export async function uploadProductImage(buffer: Buffer, staffId: string) {
  const asset = await uploadImageBuffer(buffer);
  await ProductImageAsset.create({ _id: asset.publicId, url: asset.url, uploadedBy: staffId });
  return asset;
}

/** Normalizes standard Cloudinary delivery URLs, including transformed or versioned ones. */
function deliveryPath(source: string): string | undefined {
  try {
    const url = new URL(source);
    const prefix = `/${env.CLOUDINARY_CLOUD_NAME}/image/upload/`;
    if (url.hostname !== 'res.cloudinary.com' || !url.pathname.startsWith(prefix)) return;
    return decodeURIComponent(url.pathname.slice(prefix.length)).replace(/\.[a-z\d]+$/i, '');
  } catch { return; }
}

function candidateId(source: string) {
  const path = deliveryPath(source);
  const folder = 'priyopet/products/';
  const start = path?.indexOf(folder) ?? -1;
  return start < 0 ? undefined : path?.slice(start);
}

export async function resolveProductImages(urls: string[], staffId?: string, previous?: ProductDoc) {
  const candidates = urls.map(candidateId).filter((id): id is string => !!id);
  const known = await ProductImageAsset.find({ $or: [{ url: { $in: urls } }, { _id: { $in: candidates } }] }).lean();
  const byUrl = new Map(known.map(asset => [asset.url, asset]));
  const byId = new Map(known.map(asset => [asset._id, asset]));
  const imageAssets = [];
  for (const url of urls) {
    const candidate = candidateId(url);
    const asset = byUrl.get(url) ?? (candidate ? byId.get(candidate) : undefined);
    if (!asset) { imageAssets.push({ url }); continue; }
    if (asset.state !== 'Available') throw Conflict('An image is no longer available. Remove it and save again.', ERROR_CODES.WORKFLOW_CONFLICT);
    if (!previous?.images?.includes(url) && String(asset.uploadedBy) !== staffId && !await referencesImage(asset._id, asset.url)) {
      throw NotFound('Uploaded image not found');
    }
    imageAssets.push({ url, publicId: asset._id });
  }
  return { images: urls, imageAssets, imagePublicIds: [...new Set(imageAssets.flatMap(asset => asset.publicId ? [asset.publicId] : []))] };
}

async function referencesImage(id: string, url: string) {
  if (await Product.exists({ $or: [{ images: url }, { imagePublicIds: id }, { 'imageAssets.publicId': id }] })) return true;
  if (await Order.exists({ 'items.image': url })) return true;
  // Older arrays may omit public IDs. Inspect any standard delivery aliases before deletion.
  const prefix = `https://res.cloudinary.com/${env.CLOUDINARY_CLOUD_NAME}/image/upload/`;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const products = Product.find({ images: { $regex: `^${escaped}`, $options: 'i' } }).select('images').lean().cursor();
  for await (const product of products) {
    if (product.images.some(image => {
      const alias = deliveryPath(image);
      return alias === id || alias?.endsWith(`/${id}`);
    })) return true;
  }
  return false;
}

/** Caller holds the image guard and has already committed any product change. */
export async function retireUnusedImage(id: string, staffId?: string): Promise<boolean> {
  const asset = await ProductImageAsset.findById(id).lean();
  if (!asset || (staffId && String(asset.uploadedBy) !== staffId)) {
    if (staffId) throw NotFound('Uploaded image not found');
    return true; // Legacy imports have no trusted upload record and are kept.
  }
  if (asset.state === 'Removed') return true;
  if (await referencesImage(id, asset.url)) {
    if (staffId) throw Conflict('This image is still used by a product', ERROR_CODES.WORKFLOW_CONFLICT);
    return true;
  }
  await ProductImageAsset.updateOne({ _id: id }, { $set: { state: 'Removing' } });
  if (!await confirmImageRemoval(id)) return false;
  await ProductImageAsset.updateOne({ _id: id }, { $set: { state: 'Removed' } });
  return true;
}

export async function discardUploadedImage(id: string, staffId: string) {
  if (!id.trim() || id.length > 300) throw BadRequest('Invalid uploaded image identifier');
  const removed = await withProductImages(() => retireUnusedImage(id, staffId));
  if (!removed) throw new AppError(502, 'Image cleanup is pending. Please retry.', ERROR_CODES.INTERNAL_ERROR);
}
