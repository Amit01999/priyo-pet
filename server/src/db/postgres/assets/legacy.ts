import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { publicId, type CommerceRepository } from '../commerce/repository.js';
import { assetEvidence, assetReferences, assetScope, lockAssetReferences } from './lifecycle.js';

const record = z.object({ _id: z.string().min(1).max(300), url: z.string(), provider: z.string().default('cloudinary'),
  uploadedBy: z.string().transform(publicId).nullish(), state: z.enum(['Available', 'Removing', 'Removed', 'Cleanup failed']).default('Available'),
  createdAt: z.date().nullish(), updatedAt: z.date().nullish(), aliases: z.array(z.string()).default([]) });

export async function importAssetFixture(repository: CommerceRepository, input: readonly unknown[]) {
  const results: { id: string; status: 'imported' | 'existing' | 'review' }[] = [];
  const parsed = input.map((value) => record.safeParse(value));
  const keys = new Map<string, number>();
  for (const item of parsed) if (item.success) {
    const key = `${item.data.provider}:${item.data._id}`;
    keys.set(key, (keys.get(key) ?? 0) + 1);
  }
  for (const item of parsed) {
    if (!item.success) { results.push({ id: 'unknown', status: 'review' }); continue; }
    const source = item.data;
    const result = await repository.transact(async (base) => {
      const tx = assetScope(base);
      const { db, f, t, s, a } = tx;
      await lockAssetReferences(tx);
      const sourceId = `${source.provider}:${source._id}`;
      async function review(reason: string, assetId?: string) {
        await db.insert(f.exceptions).values({ source: sourceId, assetId, reason, evidence: { priorState: source.state,
          url: source.url, originalOperator: source.uploadedBy, sourceCreatedAt: source.createdAt, sourceUpdatedAt: source.updatedAt } }).onConflictDoNothing();
        return { id: source._id, status: 'review' as const };
      }
      if ((keys.get(sourceId) ?? 0) > 1) return review('duplicate_provider_registration');
      const proof = assetEvidence.safeParse({ provider: source.provider, publicId: source._id, url: source.url, aliases: source.aliases });
      if (!proof.success) return review('invalid_provider_registration');
      const [existing] = await db.select().from(f.assets).where(and(eq(f.assets.provider, source.provider), eq(f.assets.providerKey, source._id)));
      if (existing) {
        const [url] = await db.select().from(f.urls).where(eq(f.urls.url, source.url));
        return url?.assetId === existing.id ? { id: source._id, status: 'existing' as const } : review('conflicting_provider_replay');
      }
      const [person] = source.uploadedBy ? await db.select({ id: a.id }).from(a).where(and(eq(a.realm, 'staff'), eq(a.publicId, source.uploadedBy))) : [];
      const registered = [source.url, ...source.aliases];
      for (const url of registered) if (await db.$count(f.urls, eq(f.urls.url, url))) return review('ambiguous_delivery_url');
      // Phase 3B.3 snapshots and Phase 3B.4 order lines remain authorities for their historical URL values.
      const hasReferences = (await db.$count(t.images, and(eq(t.images.url, source.url), isNull(t.images.detachedAt)))) > 0 ||
        (await db.$count(s.lines, eq(s.lines.image, source.url))) > 0;
      const state = !person || (source.state === 'Removed' && hasReferences) ? 'Review' :
        source.state === 'Removing' ? 'Uncertain' : source.state === 'Cleanup failed' ? 'Failed' : source.state;
      const [asset] = await db.insert(f.assets).values({ provider: source.provider, providerKey: source._id, purpose: 'product', visibility: 'public',
        uploadedBy: person?.id, legacyOperator: source.uploadedBy, state, ownership: person ? 'legacy-record' : 'unverified',
        createdAt: source.createdAt, updatedAt: source.updatedAt }).returning();
      await db.insert(f.urls).values([...new Set(registered)].map((url) => ({ url, assetId: asset.id,
        evidence: url === source.url ? 'source-registry' as const : 'approved-alias' as const })));
      if (state === 'Uncertain' || state === 'Failed') {
        const observed = new Date();
        await db.insert(f.cleanup).values({ assetId: asset.id, state, attempt: 0, initiatedBy: person?.id,
          issue: 'Imported provider operation requires reconciliation', requestedAt: source.updatedAt ?? observed, updatedAt: observed });
      }
      if (state === 'Review') return review(person ? 'removed_asset_still_referenced' : 'ownership_not_verified', asset.id);
      return { id: source._id, status: 'imported' as const };
    });
    results.push(result);
  }
  const reconciliation = await repository.read(async (base) => {
    const tx = assetScope(base);
    const { db, f, t } = tx;
    const assets = await db.select().from(f.assets);
    let shared = 0;
    for (const asset of assets) {
      const refs = await assetReferences(tx, asset);
      shared += Number(refs.products + refs.orders > 1);
    }
    const [unmanaged] = await db.select({ n: sql<number>`count(*)::int` }).from(t.images)
      .leftJoin(f.urls, eq(f.urls.url, t.images.url)).where(and(isNull(t.images.detachedAt), isNull(f.urls.url)));
    return { productImages: await db.$count(t.images, isNull(t.images.detachedAt)), managed: assets.filter((asset) => asset.ownership !== 'unverified').length,
      unmanaged: unmanaged.n, shared, unresolved: await db.$count(f.exceptions), pendingCleanup: await db.$count(f.cleanup, sql`${f.cleanup.state} <> 'Removed'`) };
  });
  return { results, reconciliation };
}
