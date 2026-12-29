import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ERROR_CODES } from '../../../config/constants.js';
import { BadRequest, Conflict, NotFound } from '../../../errors/httpErrors.js';
import { accountFor, commerceWrite, type CommerceRepository, type CommerceSession, type Scope } from '../commerce/repository.js';
import { defineAssetTables, type AssetTables } from './schema.js';

type Asset = AssetTables['assets']['$inferSelect'];
type CleanupAction = AssetTables['cleanup']['$inferSelect'];
export type AssetScope = Scope & { f: AssetTables; assetNamespace: string };
export function assetScope(tx: Scope): AssetScope {
  const assetNamespace = tx.t.schema.schemaName === 'priyopet_commerce' ? 'priyopet_files' : `${tx.t.schema.schemaName}_fs`;
  return { ...tx, f: defineAssetTables(assetNamespace, tx.a), assetNamespace };
}

/** Implemented only by local test providers in this phase. Proof is obtained server-side. */
export type AssetProvider = {
  confirmDraft(token: string, staffId: string): Promise<unknown>;
  remove(providerAsset: { provider: string; key: string }): Promise<'removed' | 'absent' | 'failed' | 'uncertain'>;
  presence(providerAsset: { provider: string; key: string }): Promise<'present' | 'absent' | 'unknown'>;
};

const httpsUrl = z.string().trim().max(2048).url().refine((value) => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
  catch { return false; }
});
export const assetEvidence = z.object({ provider: z.string().min(1).max(100), publicId: z.string().trim().min(1).max(300),
  url: httpsUrl, aliases: z.array(httpsUrl).max(20).default([]), contentType: z.string().max(200).optional(),
  bytes: z.number().int().safe().nonnegative().optional(), version: z.string().max(200).optional(), checksum: z.string().max(200).optional(),
});
export const petPhotoMetadata = z.object({ contentType: z.enum(['image/jpeg', 'image/png']), bytes: z.number().int().min(1).max(5 * 1024 * 1024),
  caption: z.string().max(500).optional(), date: z.string().date().optional() });

export async function lockAssetReferences(tx: AssetScope) {
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${tx.assetNamespace}), 30906)`);
}

/** Conservative compatibility for older Cloudinary delivery aliases. This only protects existing assets. */
function couldBeCloudinaryAlias(source: string, urls: Set<string>, providerKey: string) {
  try {
    const candidate = new URL(source);
    if (candidate.protocol !== 'https:' || candidate.hostname !== 'res.cloudinary.com') return false;
    const parts = decodeURIComponent(candidate.pathname).split('/');
    if (parts[2] !== 'image' || parts[3] !== 'upload') return false;
    if (![...urls].some((value) => {
      const known = new URL(value);
      return known.hostname === candidate.hostname && decodeURIComponent(known.pathname).split('/')[1] === parts[1];
    })) return false;
    const object = parts.slice(4).join('/').replace(/\.[a-z\d]+$/i, '');
    return object === providerKey || object.endsWith(`/${providerKey}`);
  } catch { return false; }
}

export async function assetReferences(tx: AssetScope, asset: Asset) {
  const { db, f, t, s } = tx;
  const rows = await db.select({ url: f.urls.url }).from(f.urls).where(eq(f.urls.assetId, asset.id));
  const urls = new Set(rows.map(({ url }) => url));
  const matchedProducts = await db.$count(t.images, and(isNull(t.images.detachedAt),
    or(inArray(t.images.url, [...urls]), and(eq(t.images.registryConfirmed, true), eq(t.images.providerPublicId, asset.providerKey)))));
  const matchedOrders = await db.$count(s.lines, inArray(s.lines.image, [...urls]));
  if (matchedProducts || matchedOrders || !asset.provider.startsWith('cloudinary')) return { products: matchedProducts, orders: matchedOrders, ambiguousAlias: false };
  const prefix = 'https://res.cloudinary.com/%';
  const productUrls = await db.selectDistinct({ url: t.images.url }).from(t.images)
    .where(and(isNull(t.images.detachedAt), sql`${t.images.url} LIKE ${prefix}`));
  const orderUrls = await db.selectDistinct({ url: s.lines.image }).from(s.lines).where(sql`${s.lines.image} LIKE ${prefix}`);
  return { products: 0, orders: 0, ambiguousAlias: [...productUrls, ...orderUrls]
    .some(({ url }) => !!url && couldBeCloudinaryAlias(url, urls, asset.providerKey)) };
}

export function fileAssets(repository: CommerceRepository, provider: AssetProvider, clock = () => new Date(), options?: {
  localProductOrigin: string;
  providerName?: string;
}) {
  const providerName=options?.providerName??'priyopet-local-product';
  const supported = options ? assetEvidence.extend({
    url: z.string().url().refine((value) => {
      const url = new URL(value);
      const parts=url.pathname.split('/');
      const productPath=providerName==='priyopet-b2-product'?'b2-images':'product-images';
      return url.origin === options.localProductOrigin && !url.username && !url.password && !url.search && !url.hash &&
        parts.length===5&&parts[1]==='api'&&parts[2]==='files'&&parts[3]===productPath&&z.string().uuid().safeParse(parts[4]).success;
    }),
    aliases: z.array(z.never()).default([]),
    provider: z.literal(providerName),
  }) : assetEvidence;
  function change<T>(staff: CommerceSession, work: (tx: AssetScope) => Promise<T>) {
    return commerceWrite(repository, async (base) => {
      const tx = assetScope(base);
      await accountFor(tx, staff, 'staff', true);
      await lockAssetReferences(tx);
      return work(tx);
    });
  }
  async function get(tx: AssetScope, id: string, staff: CommerceSession) {
    if (!z.string().uuid().safeParse(id).success) throw NotFound('Uploaded image not found');
    const [asset] = await tx.db.select().from(tx.f.assets).where(and(eq(tx.f.assets.id, id), eq(tx.f.assets.uploadedBy, staff.accountId),
      eq(tx.f.assets.visibility, 'public'), eq(tx.f.assets.purpose, 'product')));
    if (!asset) throw NotFound('Uploaded image not found');
    return asset;
  }
  async function eligible(tx: AssetScope, asset: Asset) {
    if (asset.ownership === 'unverified' || asset.state === 'Review')
      throw Conflict('Image ownership is awaiting review', ERROR_CODES.WORKFLOW_CONFLICT);
    const refs = await assetReferences(tx, asset);
    const savedInSettings=tx.assetNamespace==='priyopet_files'&&['priyopet-local-product','priyopet-b2-product'].includes(asset.provider)&&
      (await tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.workspace_settings WHERE
        (key='business_setup' AND ${asset.providerKey} IN (value->'settings'->'website'->>'logoId',value->'settings'->'shop'->>'qrId',value->'settings'->'campaign'->>'qrId'))
        OR (key='editorial_content' AND (value->'homepage'->>'heroImage'=${asset.providerKey}
          OR EXISTS(SELECT FROM jsonb_array_elements(value->'placements') placement WHERE placement->>'asset'=${asset.providerKey})))`)).rows.length>0;
    if (refs.products || refs.orders || refs.ambiguousAlias || savedInSettings)
      throw Conflict('This image is still referenced or requires historical review', ERROR_CODES.WORKFLOW_CONFLICT);
  }
  async function transition(tx: AssetScope, id: string, state: CleanupAction['state'], issue?: string) {
    const at = clock();
    await tx.db.update(tx.f.assets).set({ state, updatedAt: at }).where(eq(tx.f.assets.id, id));
    const [record] = await tx.db.update(tx.f.cleanup).set({ state, issue: issue ?? null, updatedAt: at }).where(eq(tx.f.cleanup.assetId, id)).returning();
    return record;
  }
  return {
    publicDraftId: (staff: CommerceSession, providerName: string, key: string) => repository.read(async (base) => {
      const tx = assetScope(base);
      await accountFor(tx, staff, 'staff');
      if (!key.trim() || key.length > 300) throw BadRequest('Invalid uploaded image identifier');
      const { db, f } = tx;
      const [asset] = await db.select({ id: f.assets.id }).from(f.assets).where(and(eq(f.assets.provider, providerName),
        eq(f.assets.providerKey, key), eq(f.assets.uploadedBy, staff.accountId), eq(f.assets.visibility, 'public'), eq(f.assets.purpose, 'product')));
      if (!asset) throw NotFound('Uploaded image not found');
      return asset.id;
    }),
    async registerDraft(staff: CommerceSession, token: string) {
      await repository.read((tx) => accountFor(tx, staff, 'staff'));
      const proof = supported.parse(await provider.confirmDraft(z.string().min(1).max(256).parse(token), staff.accountId));
      return change(staff, async (tx) => {
        const { db, f } = tx;
        const at = clock();
        const [created] = await db.insert(f.assets).values({ provider: proof.provider, providerKey: proof.publicId,
          purpose: 'product', visibility: 'public', state: 'Available', ownership: 'attested', uploadedBy: staff.accountId,
          originalContentType: proof.contentType, bytes: proof.bytes, version: proof.version, contentHash: proof.checksum,
          createdAt: at, updatedAt: at }).onConflictDoNothing().returning();
        const [asset] = created ? [created] : await db.select().from(f.assets)
          .where(and(eq(f.assets.provider, proof.provider), eq(f.assets.providerKey, proof.publicId)));
        if (!asset || asset.uploadedBy !== staff.accountId || asset.state !== 'Available' || asset.visibility !== 'public')
          throw Conflict('Image registration is unavailable', ERROR_CODES.WORKFLOW_CONFLICT);
        for (const url of new Set([proof.url, ...proof.aliases])) {
          const [alias] = await db.insert(f.urls).values({ url, assetId: asset.id, evidence: url === proof.url ? 'provider' : 'approved-alias' }).onConflictDoNothing().returning();
          if (!alias) {
            const [existing] = await db.select().from(f.urls).where(eq(f.urls.url, url));
            if (existing?.assetId !== asset.id) throw Conflict('Delivery URL already has different ownership evidence', ERROR_CODES.WORKFLOW_CONFLICT);
          }
        }
        return { id: asset.id, url: proof.url, publicId: proof.publicId };
      });
    },
    queue: (staff: CommerceSession, id: string) => change(staff, async (tx) => {
      const asset = await get(tx, id, staff);
      if (asset.state !== 'Available') {
        if (asset.state === 'Review') await eligible(tx, asset);
        return asset.state;
      }
      await eligible(tx, asset);
      const at = clock();
      await tx.db.insert(tx.f.cleanup).values({ assetId: id, state: 'Queued', initiatedBy: staff.accountId, requestedAt: at, updatedAt: at });
      return (await transition(tx, id, 'Queued')).state;
    }),
    async process(staff: CommerceSession, id: string) {
      const task = await change(staff, async (tx) => {
        const asset = await get(tx, id, staff);
        if (asset.state !== 'Queued' && asset.state !== 'Failed') return { state: asset.state };
        await eligible(tx, asset);
        const [ticket] = await tx.db.update(tx.f.cleanup).set({ attempt: sql`${tx.f.cleanup.attempt} + 1` })
          .where(eq(tx.f.cleanup.assetId, id)).returning();
        if (!ticket) throw BadRequest('No approved cleanup exists');
        await transition(tx, id, 'Removing');
        return { state: 'Removing' as const, ticket, asset };
      });
      if (!task.asset || !task.ticket) return task.state;
      const { ticket, asset } = task;
      let result: Awaited<ReturnType<AssetProvider['remove']>>;
      try { result = await provider.remove({ provider: asset.provider, key: asset.providerKey }); }
      catch { result = 'uncertain'; }
      return change(staff, async (tx) => {
        const [current] = await tx.db.select().from(tx.f.cleanup).where(eq(tx.f.cleanup.assetId, id));
        if (current?.state !== 'Removing' || current.attempt !== ticket.attempt) return current?.state ?? 'Uncertain';
        const next = result === 'removed' || result === 'absent' ? 'Removed' : result === 'failed' ? 'Failed' : 'Uncertain';
        return (await transition(tx, id, next, next === 'Removed' ? undefined : 'Provider removal not confirmed')).state;
      });
    },
    async reconcile(staff: CommerceSession, id: string) {
      const snapshot = await repository.read(async (base) => {
        const tx = assetScope(base);
        await accountFor(tx, staff, 'staff');
        const asset = await get(tx, id, staff);
        const [task] = await tx.db.select().from(tx.f.cleanup).where(eq(tx.f.cleanup.assetId, id));
        return { asset, task };
      });
      if (!snapshot.task || (snapshot.task.state !== 'Uncertain' && snapshot.task.state !== 'Removing')) return snapshot.asset.state;
      const providerState = await provider.presence({ provider: snapshot.asset.provider, key: snapshot.asset.providerKey }).catch(() => 'unknown' as const);
      return change(staff, async (tx) => {
        const [current] = await tx.db.select().from(tx.f.cleanup).where(eq(tx.f.cleanup.assetId, id));
        if (!current || current.state !== snapshot.task.state || current.attempt !== snapshot.task.attempt) return current?.state ?? 'Uncertain';
        // A live remover may still be running. Only confirmed absence can close its attempt.
        if (providerState === 'absent') return (await transition(tx, id, 'Removed')).state;
        if (providerState === 'present' && current.state === 'Uncertain')
          return (await transition(tx, id, 'Failed', 'Asset remains present. Retry is available.')).state;
        return current.state;
      });
    },
    review: (staff: CommerceSession) => repository.read(async (base) => {
      const tx = assetScope(base);
      await accountFor(tx, staff, 'staff');
      const { db, f } = tx;
      const records = await db.select().from(f.assets).where(eq(f.assets.visibility, 'public')).limit(100);
      const details = [];
      for (const asset of records) details.push({ id: asset.id, ownership: asset.ownership, state: asset.state, refs: await assetReferences(tx, asset) });
      const cleanup = await db.select().from(f.cleanup).where(inArray(f.cleanup.state, ['Queued', 'Removing', 'Failed', 'Uncertain'])).limit(100);
      const exceptions = await db.select({ source: f.exceptions.source, reason: f.exceptions.reason }).from(f.exceptions).limit(100);
      return { details, cleanup, exceptions };
    }),
  };
}
