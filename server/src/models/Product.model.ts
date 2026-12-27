import { Schema, model, Types } from 'mongoose';

const variantSchema = new Schema(
  {
    label: { type: String, required: true, trim: true }, // e.g. "Size 6"
    priceRegular: { type: Number, required: true, min: 0 },
    priceDiscounted: { type: Number, required: true, min: 0 },
    stock: { type: Number, required: true, min: 0, default: 0 },
    isEnabled: { type: Boolean, default: true },
    isRetired: { type: Boolean, default: false },
    previousLabels: { type: [String], default: undefined, select: false },
  },
  { _id: true }
);

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    description: { type: String, trim: true, default: '' },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category' },

    images: { type: [String], default: [] },
    // Cloudinary public_ids for the entries in `images`, kept only so a removed/replaced
    // image can be deleted from Cloudinary later (see product.service.ts). Not positionally
    // matched to `images` — it's just the current set of Cloudinary assets this product owns.
    imagePublicIds: { type: [String], default: [] },
    imageAssets: { type: [new Schema({ url: String, publicId: String }, { _id: false })], default: undefined },

    /** When true, pricing/stock live per-entry in `variants`; when false, the top-level
     *  price/stock fields apply. Keeps the common single-SKU case (no variant UI) simple
     *  while still supporting products like "Cat Collar" that need per-size pricing. */
    hasVariants: { type: Boolean, default: false },
    priceRegular: { type: Number, min: 0 },
    priceDiscounted: { type: Number, min: 0 },
    stock: { type: Number, min: 0, default: 0 },
    variants: { type: [variantSchema], default: [] },

    isEnabled: { type: Boolean, default: true },
    archivedAt: { type: Date },
    inventoryRevision: { type: Number, default: 0 },
    catalogRevision: { type: Number, default: 0 },
    inventoryOperation: { type: String, select: false },
    stockRestorationReceipts: { type: [String], select: false, default: undefined },
  },
  { timestamps: true }
);

productSchema.index({ name: 'text', description: 'text' });
productSchema.index({ categoryId: 1 });
productSchema.index({ isEnabled: 1 });

export interface ProductVariant {
  _id: Types.ObjectId;
  label: string;
  priceRegular: number;
  priceDiscounted: number;
  stock: number;
  isEnabled?: boolean;
  isRetired?: boolean;
  previousLabels?: string[];
}

export interface ProductDoc {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  categoryId?: Types.ObjectId;
  images: string[];
  imagePublicIds: string[];
  imageAssets?: { url: string; publicId?: string }[];
  hasVariants: boolean;
  priceRegular?: number;
  priceDiscounted?: number;
  stock?: number;
  variants: ProductVariant[];
  isEnabled: boolean;
  archivedAt?: Date;
  inventoryRevision?: number;
  catalogRevision?: number;
  inventoryOperation?: string;
  stockRestorationReceipts?: string[];
  createdAt: Date;
  updatedAt: Date;
}

export const Product = model('Product', productSchema);
