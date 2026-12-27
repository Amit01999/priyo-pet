import { Schema, model } from 'mongoose';

// A stock change lives here after its product acknowledges it. The product holds
// at most one unacknowledged movement, even when a worker stops after writing it.
const stockMovementSchema = new Schema({
  _id: { type: String, required: true },
  productId: { type: Schema.Types.ObjectId, required: true },
  orderId: { type: Schema.Types.ObjectId, required: true },
  kind: { type: String, enum: ['Reserve', 'Release', 'Restore'], required: true },
  status: { type: String, enum: ['Pending', 'Applied', 'Declined'], required: true },
  plannedRevision: { type: Number },
  issue: { type: String },
}, { timestamps: true });

stockMovementSchema.index({ orderId: 1 });
stockMovementSchema.index({ status: 1, updatedAt: 1 });

export const StockMovement = model('StockMovement', stockMovementSchema);
