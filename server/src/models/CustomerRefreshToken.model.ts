import { Schema, model, Types } from 'mongoose';
import type { RefreshSession } from '../services/session.service.js';

const customerRefreshTokenSchema = new Schema<RefreshSession>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    sessionVersion: { type: Number },
    accountGeneration: { type: Number },
    previousTokenHashes: { type: [String], default: [] },
    rotatedAt: { type: Date },
    userAgent: { type: String },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Self-cleaning: MongoDB drops the document once expiresAt is in the past.
customerRefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface CustomerRefreshTokenDoc extends RefreshSession {
  customerId: Types.ObjectId;
}

export const CustomerRefreshToken = model('CustomerRefreshToken', customerRefreshTokenSchema);
