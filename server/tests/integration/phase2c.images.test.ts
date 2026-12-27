import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { Product } from '../../src/models/Product.model.js';
import { ProductImageAsset } from '../../src/models/ProductImageAsset.model.js';
import { createTestAdmin } from '../helpers/factories.js';
import { Order } from '../../src/models/Order.model.js';
import { Types } from 'mongoose';

const upload = vi.fn();
const destroy = vi.fn();
vi.mock('cloudinary', () => ({ v2: { config: vi.fn(), uploader: {
  upload_stream: (...args: unknown[]) => upload(...args), destroy: (...args: unknown[]) => destroy(...args),
} } }));

const app = createApp();
const products = '/api/admin/shop/products';
const legacyUrl = 'https://example.test/legacy.jpg';

async function auth(email: string) {
  const { password } = await createTestAdmin({ email });
  return `Bearer ${(await request(app).post('/api/admin/auth/login').send({ email, password }).expect(200)).body.data.accessToken}`;
}

const registered = (name: string) => ({ secure_url: `https://res.cloudinary.com/test-cloud/image/upload/v1/priyopet/products/${name}.jpg`, public_id: `priyopet/products/${name}` });
function attach(token: string, name: string) {
  return request(app).post(`${products}/upload-image`).set('Authorization', token)
    .attach('image', Buffer.from(name), { filename: `${name}.jpg`, contentType: 'image/jpeg' });
}

const fields = { name: 'Image Product', priceRegular: 100, priceDiscounted: 90, stock: 3 };

beforeEach(() => {
  destroy.mockReset().mockResolvedValue({ result: 'ok' });
  upload.mockReset().mockImplementation((_options, callback) => ({ end: (bytes: Buffer) => callback(null, registered(bytes.toString())) }));
});

describe('managed product image ownership and write ordering', () => {
  it('registers concurrent uploads and saves canonical pairs in the requested display order', async () => {
    const token = await auth('images@example.test');
    const [first, second] = await Promise.all([attach(token, 'first').expect(201), attach(token, 'second').expect(201)]);
    const images = [second.body.data.url, legacyUrl, first.body.data.url];
    const saved = await request(app).post(products).set('Authorization', token)
      .send({ ...fields, images, imagePublicIds: ['unrelated', first.body.data.publicId] }).expect(201);
    expect(saved.body.data.imageAssets).toEqual([
      { url: images[0], publicId: second.body.data.publicId }, { url: legacyUrl }, { url: images[2], publicId: first.body.data.publicId },
    ]);
    expect(destroy).not.toHaveBeenCalled();
  });

  it('rejects another staff member or an arbitrary ID from deleting a draft', async () => {
    const owner = await auth('owner-images@example.test');
    const other = await auth('other-images@example.test');
    const draft = (await attach(owner, 'private-draft').expect(201)).body.data;
    await request(app).delete(`${products}/upload-image`).set('Authorization', other).query({ publicId: draft.publicId }).expect(404);
    await request(app).delete(`${products}/upload-image`).set('Authorization', owner).query({ publicId: 'unrelated' }).expect(404);
    expect(destroy).not.toHaveBeenCalled();
    await request(app).delete(`${products}/upload-image`).set('Authorization', owner).query({ publicId: draft.publicId }).expect(200);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledWith(draft.publicId);
  });

  it('keeps shared legacy delivery aliases and refuses to delete a saved asset through draft cleanup', async () => {
    const token = await auth('shared-images@example.test');
    const draft = (await attach(token, 'shared').expect(201)).body.data;
    const product = (await request(app).post(products).set('Authorization', token).send({ ...fields, images: [draft.url] }).expect(201)).body.data;
    await request(app).delete(`${products}/upload-image`).set('Authorization', token).query({ publicId: draft.publicId }).expect(409);
    await Product.create({ ...fields, slug: 'legacy-shared-image', images: [draft.url.replace('/v1/', '/c_fill,w_340/v1/')] });
    await request(app).delete(`${products}/${product._id}`).set('Authorization', token).expect(200);
    expect(destroy).not.toHaveBeenCalled();
    expect((await ProductImageAsset.findById(draft.publicId))?.state).toBe('Available');
  });

  it('keeps saved assets on a failed save and records a provider failure after a later successful replacement', async () => {
    const token = await auth('failure-images@example.test');
    const draft = (await attach(token, 'previous').expect(201)).body.data;
    const product = (await request(app).post(products).set('Authorization', token).send({ ...fields, images: [draft.url] }).expect(201)).body.data;
    await Product.create({ ...fields, slug: 'occupied' });
    await request(app).patch(`${products}/${product._id}`).set('Authorization', token).send({ slug: 'occupied', images: [] }).expect(409);
    expect(destroy).not.toHaveBeenCalled();
    expect((await Product.findById(product._id))?.images).toEqual([draft.url]);
    destroy.mockRejectedValueOnce(new Error('Test provider failure'));
    await request(app).patch(`${products}/${product._id}`).set('Authorization', token).send({ images: [legacyUrl] }).expect(200);
    expect((await Product.findById(product._id))?.images).toEqual([legacyUrl]);
    expect((await ProductImageAsset.findById(draft.publicId))?.state).toBe('Removing');
    await request(app).post(products).set('Authorization', token).send({ ...fields, slug: 'reuse-pending', images: [draft.url] }).expect(409);
    await request(app).delete(`${products}/upload-image`).set('Authorization', token).query({ publicId: draft.publicId }).expect(200);
    expect((await ProductImageAsset.findById(draft.publicId))?.state).toBe('Removed');
  });

  it('retains an uploaded image referenced by a saved order snapshot', async () => {
    const token = await auth('order-images@example.test');
    const draft = (await attach(token, 'order-snapshot').expect(201)).body.data;
    const product = (await request(app).post(products).set('Authorization', token).send({ ...fields, images: [draft.url] }).expect(201)).body.data;
    await Order.create({
      customerId: new Types.ObjectId(), orderNumber: 'IMAGE-ORDER', shippingName: 'Order Fixture', shippingPhone: '01700000000',
      shippingAddress: 'Fixture street', shippingDistrict: 'Fixture district', subtotal: 90, deliveryCharge: 60, total: 150,
      paymentAmount: 150, paymentReference: 'IMAGE-ORDER-REF', paymentConfirmedByUser: true,
      items: [{ productId: product._id, name: 'Image Product', image: draft.url, quantity: 1,
        unitPriceRegular: 100, unitPriceDiscounted: 90, lineTotal: 90 }],
    });
    await request(app).delete(`${products}/${product._id}`).set('Authorization', token).expect(200);
    expect(destroy).not.toHaveBeenCalled();
    expect((await ProductImageAsset.findById(draft.publicId))?.state).toBe('Available');
  });
});
