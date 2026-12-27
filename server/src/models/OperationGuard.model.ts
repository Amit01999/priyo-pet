import { Schema, model } from 'mongoose';

const operationGuardSchema = new Schema({
  _id: { type: String, required: true },
  owner: { type: String, required: true },
  startedAt: { type: Date, required: true },
});

export const OperationGuard = model('OperationGuard', operationGuardSchema);
