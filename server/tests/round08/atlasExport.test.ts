import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mongo } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { expect, it } from 'vitest';
import { scanAtlasForExport } from '../../scripts/atlas-direct-source.js';
import { createExportManifest, loadExportData, parseExportManifest, privateExportDirectory } from '../../scripts/atlas-export-file.js';

it('preserves exact BSON types, counts and digest with a credential that can write',async()=>{
  const replica=await MongoMemoryReplSet.create({binary:{version:'7.0.24'},replSet:{count:1}});
  const client=new mongo.MongoClient(replica.getUri('priyopet'),{monitorCommands:true});
  const root=await mkdtemp(join(tmpdir(),'priyopet-export-test-'));
  try{
    const db=client.db('priyopet');
    for(const name of ['admins','appointments','campaigns','customers','orders','products'])await db.createCollection(name);
    const sourceId=new mongo.ObjectId();
    const timestamp=new Date('2026-09-01T08:00:00Z');
    await db.collection('products').insertOne({_id:sourceId,decimal:mongo.Decimal128.fromString('123.45'),
      revision:mongo.BSON.Long.fromString('9223372036854775806'),createdAt:timestamp});
    const observed:string[]=[];
    const monitor=(event:mongo.CommandStartedEvent)=>{
      if(event.databaseName==='priyopet')observed.push(event.commandName);
    };
    client.on('commandStarted',monitor);
    const {manifest,bson}=await createExportManifest(client,'a'.repeat(64));
    client.off('commandStarted',monitor);
    expect(observed).toContain('find');
    expect(observed.every(name=>['find','getMore','listCollections','listIndexes'].includes(name))).toBe(true);
    expect(parseExportManifest(manifest)).toEqual(manifest);
    expect(manifest.inventory.products.documents).toBe(1);
    const raw=mongo.BSON.deserialize(bson,{promoteLongs:false});
    expect(raw._id).toEqual(sourceId);
    expect(raw.decimal).toBeInstanceOf(mongo.Decimal128);
    expect(raw.revision).toBeInstanceOf(mongo.BSON.Long);
    expect(raw.createdAt).toEqual(timestamp);
    const folder=await privateExportDirectory(await realpath(root));
    const file=join(folder,'source.bson');
    await writeFile(file,bson,{mode:0o600});
    const loaded=await loadExportData(folder,manifest);
    expect(loaded.data.products[0]).toMatchObject({_id:sourceId.toHexString(),decimal:'123.45',createdAt:timestamp});
    const changed=await readFile(file);
    changed[5]^=1;
    await writeFile(file,changed);
    await expect(loadExportData(folder,manifest)).rejects.toThrow('checksum');
    await db.collection('unmapped').insertOne({active:true});
    const unknown=await createExportManifest(client,'a'.repeat(64));
    expect(unknown.manifest.inventory.unmapped.documents).toBe(1);
    expect((await scanAtlasForExport(client,false)).contentSha256).toBe(unknown.manifest.contentSha256);
    await expect(loadExportData(folder,unknown.manifest)).rejects.toThrow('without a reviewed PostgreSQL mapping');
  }finally{
    await client.close();
    await replica.stop();
    await rm(root,{recursive:true,force:true});
  }
});
