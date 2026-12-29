import express from 'express';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { b2ProductFiles } from '../../src/db/postgres/application/b2ProductFiles.js';
import { imageKey, mediaDigest, optimizePublicImage } from '../../src/db/postgres/application/b2Media.js';
import type { CommerceRepository } from '../../src/db/postgres/commerce/repository.js';
import { cloudinaryImageReference, validateAtlasB2Map } from '../../scripts/atlas-b2-images.js';
import type { AtlasData } from '../../scripts/atlas-conversion.js';

it('decodes content, emits bounded WebP renditions and rejects mismatched input types',async()=>{
  const source=await sharp({create:{width:1600,height:800,channels:3,background:'#146844'}}).png().toBuffer();
  const images=await optimizePublicImage(source,'image/png');
  for(const width of ['480','1280'] as const){
    const variant=images[width];
    expect(variant.sha256).toBe(mediaDigest(variant.data));
    expect(await sharp(variant.data).metadata()).toMatchObject({format:'webp',width:Number(width),height:Number(width)/2});
  }
  await expect(optimizePublicImage(source,'image/jpeg')).rejects.toThrow();
});

it('serves an approved public rendition and never requests B2 for an unregistered object',async()=>{
  const bytes=await sharp({create:{width:1,height:1,channels:3,background:'#146844'}}).webp().toBuffer();
  const checksum=mediaDigest(bytes);
  const asset={bytes:String(bytes.length),checksum};
  let registered=false;
  const read=vi.fn(async()=> registered?asset:undefined);
  const repository={read} as unknown as CommerceRepository;
  const fetch=vi.fn(async()=>({bytes:bytes.length,checksum,type:'image/webp',data:bytes}));
  const store={read:fetch} as unknown as Parameters<typeof b2ProductFiles>[2];
  const app=express().use('/api/files',b2ProductFiles(repository,'http://127.0.0.1',store).router)
    .use(((error, _req, res, _next)=>res.status(error.statusCode??500).end()) as express.ErrorRequestHandler);
  const id=randomUUID();
  await request(app).get('/api/files/b2-images/'+id).expect(404);
  expect(fetch).not.toHaveBeenCalled();
  registered=true;
  await request(app).get('/api/files/b2-images/'+id+'?width=55').expect(404);
  await request(app).get('/api/files/b2-images/'+id).expect(200).expect('Content-Type',/image\/webp/);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(imageKey(id,'1280'),{bytes:bytes.length,checksum});
});

it('accepts only same-account Cloudinary references and binds media evidence to the source digest',()=>{
  const source='https://res.cloudinary.com/clinic/image/upload/w_300/v1/priyopet/products/sample.jpg';
  expect(cloudinaryImageReference(source,'clinic')).toBe('priyopet/products/sample');
  expect(cloudinaryImageReference(source,'external')).toBeUndefined();
  expect(cloudinaryImageReference('https://example.test/image.png','clinic')).toBeUndefined();
  const data={products:[],orders:[],productimageassets:[]} as unknown as AtlasData;
  const archiveSha256='a'.repeat(64);
  expect(validateAtlasB2Map({archiveSha256,images:[]},archiveSha256,data).images).toEqual([]);
  expect(()=>validateAtlasB2Map({archiveSha256,images:[]},'b'.repeat(64),data)).toThrow();
});
