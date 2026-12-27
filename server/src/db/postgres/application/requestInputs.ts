import {z} from 'zod';
import {numberInput,objectId} from '../../../validators/primitives.js';

export const mfaChallenge=z.object({token:z.string().length(64),kind:z.enum(['totp','recovery']),code:z.string().max(64)}).strict();
export const mfaEnrollment=z.object({id:objectId,token:z.string().length(64),code:z.string().regex(/^\d{6}$/)}).strict();
export const resetMfa=z.object({password:z.string().min(1).max(256),verifiedIdentity:z.literal(true)}).strict();
export const changePassword=z.object({current:z.string().min(1).max(256),next:z.string().min(8).max(72)}).strict();
export const positivePage=z.coerce.number().int().min(1).default(1);
export const shopDirectory=z.object({page:positivePage,limit:z.coerce.number().int().min(1).max(100).default(20),search:z.string().trim().max(200).optional()});
export const deliveryCharge=z.object({deliveryChargeBdt:numberInput.pipe(z.number().min(0).max(Number.MAX_SAFE_INTEGER))}).strict();
export const cartRevision=z.object({revision:z.number().int().safe().nonnegative().optional()});
