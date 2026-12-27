import { Schema, model, Types } from 'mongoose';
import type { RefreshSession } from '../services/session.service.js';

const refreshTokenSchema = new Schema<RefreshSession>(
  {
    adminId: { type: Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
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
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface RefreshTokenDoc extends RefreshSession {
  adminId: Types.ObjectId;
}

export const RefreshToken = model('RefreshToken', refreshTokenSchema);
