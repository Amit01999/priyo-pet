import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { mongo } from 'mongoose';

export const atlasSourceDatabase='priyopet';

export async function readAtlasSourceUri() {
  const raw=parseEnv(await readFile(resolve('.env'),'utf8')).MONGODB_URI;
  const url=URL.parse(raw??'');
  if(!raw||!url||url.protocol!=='mongodb+srv:'||!url.hostname.endsWith('.mongodb.net')||
    url.pathname!=='/'+atlasSourceDatabase||!url.username||!url.password||url.hash||url.port||
    [...url.searchParams].some(([key,value])=>/^(tls|ssl)$/i.test(key)&&value.toLowerCase()!=='true'||
      /^(tlsInsecure|tlsAllowInvalidCertificates|tlsAllowInvalidHostnames|directConnection)$/i.test(key)&&value.toLowerCase()!=='false'))
    throw new Error('Verify the existing Atlas SRV and explicit PriyoPet database in server/.env');
  return raw;
}

export async function sourceConnection() {
  const raw=await readAtlasSourceUri();
  const client=new mongo.MongoClient(raw,{retryWrites:false,readPreference:'primary',serverSelectionTimeoutMS:10_000,
    appName:'PriyoPetAtlasReadOnlyRehearsal'});
  return {client,uri:raw};
}
