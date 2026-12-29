import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { z } from 'zod';
import type { Scope } from '../commerce/repository.js';
import { b2PublicProvider,localPublicProvider } from '../assets/providerNames.js';
import { readBusinessSettings } from './businessSettings.js';
import { clinicProfileInput,readClinicProfile } from './governance.js';

export type DocumentLogoReader=(id:string,integrity:{bytes:number;checksum:string})=>Promise<Buffer>;
export type DocumentBranding=z.infer<typeof documentBranding>;
export const documentBranding=clinicProfileInput.extend({logoPng:z.string().max(450_000).regex(/^[A-Za-z0-9+/]+={0,2}$/).optional()});

export async function snapshotDocumentBranding(tx:Scope,readLogo?:DocumentLogoReader):Promise<DocumentBranding> {
  const {profile}=await readClinicProfile(tx);
  const {settings}=await readBusinessSettings(tx);
  const logo=settings.website.logoId;
  if(!logo)return profile;
  const {rows:[asset]}=await tx.db.execute<{provider:string;bytes:string|null;checksum:string|null;payload:Buffer|null}>(sql`
    SELECT a.provider,a.size_bytes::text AS bytes,a.content_hash AS checksum,b.payload
    FROM priyopet_files.assets a LEFT JOIN priyopet_workspace.product_blobs b ON a.provider=${localPublicProvider} AND b.id::text=a.provider_key
    WHERE a.provider_key=${logo} AND a.provider IN (${b2PublicProvider},${localPublicProvider})
      AND a.visibility='public' AND a.purpose='product' AND a.state='Available' AND a.ownership='attested' LIMIT 1`);
  try {
    const source=asset?.provider===b2PublicProvider&&readLogo&&asset.bytes&&asset.checksum?
      await readLogo(logo,{bytes:Number(asset.bytes),checksum:asset.checksum}):asset?.payload;
    if(!source)return profile;
    const png=await sharp(source,{limitInputPixels:24_000_000}).resize({width:256,height:128,fit:'inside',withoutEnlargement:true}).png().toBuffer();
    return documentBranding.parse({...profile,logoPng:png.toString('base64')});
  } catch {
    console.warn('PriyoPet document logo unavailable. The built-in mark was used.');
    return profile;
  }
}
