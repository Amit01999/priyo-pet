import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createCampaign5Fixture, type Campaign5Fixture } from './campaign5Fixture.js';
import { simple } from './commerceFixture.js';
import { assetEvidence, fileAssets, petPhotoMetadata, type AssetProvider } from '../../src/db/postgres/assets/lifecycle.js';
import { commerceCheckout } from '../../src/db/postgres/sales/checkout.js';
import { submission } from './salesFixture.js';

let f: Campaign5Fixture;
beforeAll(async () => { f = await createCampaign5Fixture(); });
afterAll(() => f?.cleanup());

function fakeProvider() {
  const remove = vi.fn<Parameters<AssetProvider['remove']>, ReturnType<AssetProvider['remove']>>(async () => 'removed');
  const presence = vi.fn<Parameters<AssetProvider['presence']>, ReturnType<AssetProvider['presence']>>(async () => 'absent');
  const confirmDraft = vi.fn(async (token: string, staffId: string) => {
    if (staffId !== f.staff.accountId) throw new Error('Upload permission missing');
    const base = `https://res.cloudinary.com/synthetic-catalogue/image/upload`;
    return { provider: 'cloudinary:synthetic-catalogue', publicId: 'priyopet/products/' + token,
      url: `${base}/v1/priyopet/products/${token}.png`, aliases: [`${base}/w_200/v1/priyopet/products/${token}.png`] };
  });
  return { remove, presence, confirmDraft, assets: fileAssets(f.repo, { confirmDraft, remove, presence }) };
}

it('keeps simultaneous uploads and additions, rejects stale ordering, and protects shared and archived images', async () => {
  const { assets, remove } = fakeProvider();
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Concurrent images' });
  const [a,b] = await Promise.all([assets.registerDraft(f.staff, 'addition-a'), assets.registerDraft(f.staff, 'addition-b')]);
  await Promise.all([f.catalogue.appendImages(f.staff, p._id, [a.url]), f.catalogue.appendImages(f.staff, p._id, [b.url])]);
  const current = await f.catalogue.detailAdmin(f.staff, p._id);
  expect(new Set(current.images)).toEqual(new Set([a.url,b.url]));
  const orderA = [...current.images].reverse();
  const writes = await Promise.allSettled([f.catalogue.replaceImages(f.staff, p._id, orderA, current.catalogRevision),
    f.catalogue.replaceImages(f.staff, p._id, [b.url], current.catalogRevision)]);
  expect(writes.filter((record) => record.status === 'fulfilled')).toHaveLength(1);
  expect((await f.catalogue.detailAdmin(f.staff, p._id)).images).toEqual(writes[0].status === 'fulfilled' ? orderA : [b.url]);
  const shared = await f.member('staff');
  await f.catalogue.createProduct(shared, { ...simple, name: 'Shared images', images: [b.url] });
  await f.catalogue.archiveProduct(f.staff, p._id);
  await expect(assets.queue(f.staff, b.id)).rejects.toMatchObject({ statusCode: 409 });
  expect(remove).not.toHaveBeenCalled();
});

it('protects known uploads from other staff, rolls back failed replacements and retains legacy external URLs', async () => {
  const { assets } = fakeProvider();
  const a = await assets.registerDraft(f.staff, 'owned-draft');
  const other = await f.member('staff');
  const old = 'https://external.example.test/unmanaged.png';
  const p = await f.catalogue.createProduct(other, { ...simple, name: 'Product before invalid edit', images: [old] });
  await expect(f.catalogue.updateProduct(other, p._id, { name: 'Should roll back', images: [a.url] })).rejects.toMatchObject({ statusCode: 409 });
  await expect(assets.queue(other, a.id)).rejects.toMatchObject({ statusCode: 404 });
  expect(await f.catalogue.detailAdmin(other, p._id)).toMatchObject({ name: p.name, images: [old] });
  await f.catalogue.replaceImages(f.staff, p._id, [a.url, old], p.catalogRevision);
  const updated = await f.catalogue.detailAdmin(f.staff, p._id);
  expect(updated.images).toEqual([a.url,old]);
  expect((await f.catalogue.detail(updated.slug)).product.images).toEqual([a.url,old]);
});

it('preserves a checkout snapshot through detachment and detects even a recorded transformed alias', async () => {
  const { assets, confirmDraft, remove } = fakeProvider();
  const a = await assets.registerDraft(f.staff, 'historical-order-image');
  const evidence = assetEvidence.parse(await confirmDraft('historical-order-image', f.staff.accountId));
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Historical cover', images: evidence.aliases });
  await f.cart.add(f.owner, { productId: p._id, quantity: 1 });
  const order = await commerceCheckout(f.repo).submit(f.owner, submission());
  await f.catalogue.replaceImages(f.staff, p._id, [], p.catalogRevision);
  expect(order.items[0].image).toBe(evidence.aliases[0]);
  await expect(assets.queue(f.staff, a.id)).rejects.toMatchObject({ statusCode: 409 });
  expect(remove).not.toHaveBeenCalled();
});

it('blocks new product references during removal, deduplicates parallel worker calls and recovers a lost acknowledgement', async () => {
  const { assets, remove } = fakeProvider();
  const draft = await assets.registerDraft(f.staff, 'cleanup-fenced');
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'Cleanup race product' });
  expect(await assets.queue(f.staff, draft.id)).toBe('Queued');
  expect(await assets.queue(f.staff, draft.id)).toBe('Queued');
  let start!: () => void;
  const entered = new Promise<void>((resolve) => { start = resolve; });
  let allow!: () => void;
  const gate = new Promise<void>((resolve) => { allow = resolve; });
  remove.mockImplementationOnce(async () => { start(); await gate; throw new Error('Synthetic lost provider acknowledgement'); });
  const pending = assets.process(f.staff, draft.id);
  await entered;
  try {
    expect(await assets.process(f.staff, draft.id)).toBe('Removing');
    await expect(f.catalogue.appendImages(f.staff, p._id, [draft.url])).rejects.toMatchObject({ statusCode: 409 });
  } finally { allow(); }
  expect(await pending).toBe('Uncertain');
  expect(await assets.reconcile(f.staff, draft.id)).toBe('Removed');
  expect(await assets.process(f.staff, draft.id)).toBe('Removed');
  expect(remove).toHaveBeenCalledTimes(1);
  expect((await f.db.select().from(f.files.cleanup).where(eq(f.files.cleanup.assetId,draft.id)))[0]).toMatchObject({ state: 'Removed', attempt: 1 });
});

it('keeps a declared provider failure retryable and requires presence evidence before retrying an uncertain deletion', async () => {
  const { assets, remove, presence } = fakeProvider();
  const draft = await assets.registerDraft(f.staff, 'cleanup-retry');
  await assets.queue(f.staff, draft.id);
  remove.mockResolvedValueOnce('failed').mockResolvedValueOnce('uncertain');
  expect(await assets.process(f.staff, draft.id)).toBe('Failed');
  expect(await assets.process(f.staff, draft.id)).toBe('Uncertain');
  expect(await assets.process(f.staff, draft.id)).toBe('Uncertain');
  presence.mockResolvedValueOnce('present');
  expect(await assets.reconcile(f.staff, draft.id)).toBe('Failed');
  expect(await assets.process(f.staff, draft.id)).toBe('Removed');
  expect(remove).toHaveBeenCalledTimes(3);
});

it('excludes private assets from public product projections and keeps pet photo validation separate', async () => {
  const p = await f.catalogue.createProduct(f.staff, { ...simple, name: 'No private leak' });
  const privateUrl = 'https://private.example.test/synthetic-pet-photo.png';
  const [asset] = await f.db.insert(f.files.assets).values({ provider: 'fake-private', providerKey: 'synthetic-private-key', purpose: 'pet-photo',
    visibility: 'private', ownership: 'unverified', state: 'Review', originalContentType: 'image/png', bytes: 100 }).returning();
  await f.db.insert(f.files.urls).values({ assetId: asset.id, url: privateUrl, evidence: 'provider' });
  await expect(f.catalogue.appendImages(f.staff, p._id, [privateUrl])).rejects.toMatchObject({ statusCode: 409 });
  expect(JSON.stringify(await f.catalogue.detail(p.slug))).not.toMatch(/synthetic-private-key|synthetic-pet-photo/);
  const { assets } = fakeProvider();
  expect(JSON.stringify(await assets.review(f.staff))).not.toContain(asset.id);
  expect(petPhotoMetadata.safeParse({ contentType: 'image/jpeg', bytes: 5 * 1024 * 1024, caption: 'Fixture', date: '2025-01-30' }).success).toBe(true);
  expect(petPhotoMetadata.safeParse({ contentType: 'image/png', bytes: 5 * 1024 * 1024 + 1 }).success).toBe(false);
  expect(petPhotoMetadata.safeParse({ contentType: 'application/pdf', bytes: 1000 }).success).toBe(false);
});
