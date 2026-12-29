import { and, eq, isNull } from 'drizzle-orm';
import { assetScope, lockAssetReferences } from '../src/db/postgres/assets/lifecycle.js';
import { b2PublicProvider } from '../src/db/postgres/application/b2Media.js';
import type { CommerceRepository } from '../src/db/postgres/commerce/repository.js';
import type { AtlasData } from './atlas-conversion.js';
import type { AtlasB2Map } from './atlas-b2-images.js';

const publicOrigin='https://www.priyopet.com';

export async function applyAtlasB2Map(repository:CommerceRepository,data:AtlasData,map:AtlasB2Map) {
  return repository.transact(async base=>{
    const tx=assetScope(base);
    await lockAssetReferences(tx);
    const {db,f,t}=tx;
    const mapped=new Map(map.images.map(image=>[image.sourceUrl,image]));
    const urls=new Map<string,string>();
    let aliases=0;
    for(const image of map.images){
      const main=image.variants['1280'];
      const url=publicOrigin+'/api/files/b2-images/'+image.id;
      const [created]=await db.insert(f.assets).values({provider:b2PublicProvider,providerKey:image.id,visibility:'public',purpose:'product',
        state:'Available',ownership:'attested',originalContentType:'image/webp',bytes:main.bytes,contentHash:main.sha256,version:main.version})
        .onConflictDoNothing().returning();
      const [existing]=created?[created]:await db.select().from(f.assets)
        .where(and(eq(f.assets.provider,b2PublicProvider),eq(f.assets.providerKey,image.id)));
      if(!existing||existing.visibility!=='public'||existing.purpose!=='product'||existing.state!=='Available'||
        existing.ownership!=='attested'||existing.bytes!==main.bytes||existing.contentHash!==main.sha256)
        throw new Error('Conflicting migrated asset registration');
      await db.insert(f.urls).values({url,assetId:existing.id,evidence:'provider'}).onConflictDoNothing();
      const [delivery]=await db.select().from(f.urls).where(eq(f.urls.url,url));
      if(delivery?.assetId!==existing.id)throw new Error('Conflicting migrated asset delivery URL');
      // A pre-existing source registration remains authoritative for that exact URL.
      await db.insert(f.urls).values({url:image.sourceUrl,assetId:existing.id,evidence:'approved-alias'}).onConflictDoNothing();
      const [alias]=await db.select({assetId:f.urls.assetId}).from(f.urls).where(eq(f.urls.url,image.sourceUrl));
      if(alias?.assetId===existing.id)aliases++;
      urls.set(image.sourceUrl,url);
    }
    let replaced=0;
    for(const source of data.products){
      if(typeof source._id!=='string'||!Array.isArray(source.images))continue;
      const [product]=await db.select({id:t.products.id}).from(t.products).where(eq(t.products.legacyId,source._id));
      if(!product)continue;
      for(const [position,sourceUrl] of source.images.entries()){
        const map=mapped.get(sourceUrl);
        if(!map)continue;
        const where=and(eq(t.images.productId,product.id),eq(t.images.position,position),isNull(t.images.detachedAt));
        const [current]=await db.select().from(t.images).where(where);
        const url=urls.get(sourceUrl)!;
        if(current?.url===url&&current.providerPublicId===map.id&&current.registryConfirmed)continue;
        if(current?.url!==sourceUrl)throw new Error('Source product image order differs from the imported archive');
        await db.update(t.images).set({url,providerPublicId:map.id,registryConfirmed:true}).where(where);
        replaced++;
      }
    }
    return {registered:map.images.length,replaced,aliases};
  });
}
