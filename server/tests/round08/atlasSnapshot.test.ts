import { randomBytes } from 'node:crypto';
import { mongo } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { describe, expect, it } from 'vitest';
import { captureSnapshotSource, parseDirectManifest, parseSnapshotManifest, verifySnapshotSource } from '../../scripts/atlas-direct-source.js';
import { snapshotSourceUrl, verifySnapshotReader } from '../../scripts/atlas-snapshot-connection.js';

const approved='mongodb+srv://fixtureReader:fixture-only@cluster0.hhqglzz.mongodb.net/priyopet';

describe('One-time Atlas snapshot copy',()=>{
  it('requires the pinned host and database and rejects unsafe connection options',()=>{
    expect(snapshotSourceUrl(`${approved}?retryWrites=true&w=majority&appName=Cluster0`).pathname).toBe('/priyopet');
    for(const input of [undefined,approved.replace('priyopet','other'),approved.replace('cluster0','unapproved'),
      `${approved}?tlsAllowInvalidCertificates=true`,`${approved}?authSource=other`,`${approved}?readPreference=secondary`]){
      expect(()=>snapshotSourceUrl(input)).toThrow();
    }
  });

  it('pins collection reads to a single timestamp and stops on content, index or credential changes',async()=>{
    const password=randomBytes(24).toString('hex');
    const replica=await MongoMemoryReplSet.create({binary:{version:'7.0.24'},replSet:{name:'snapshotfixture',count:1,
      auth:{enable:true,force:true,customRootName:'fixtureRoot',customRootPwd:password}}});
    const connect=(username:string)=>new mongo.MongoClient(replica.getUri('priyopet'),{auth:{username,password},
      authSource:'admin',retryWrites:false,readPreference:'primary',monitorCommands:true});
    const admin=connect('fixtureRoot');
    const reader=connect('fixtureReader');
    try{
      const db=admin.db('priyopet');
      for(const name of ['admins','appointments','campaigns','customers','orders','products'])await db.createCollection(name);
      await db.collection('products').insertOne({name:'Initial fixture'});
      await admin.db('admin').command({createUser:'fixtureReader',pwd:password,roles:[{role:'read',db:'priyopet'}]});
      const verify=()=>verifySnapshotReader(reader,new URL(approved));
      const finds:{session:string;time:string|undefined;database:string}[]=[];
      reader.on('commandStarted',event=>{
        if(event.commandName!=='find')return;
        expect(event.command.readConcern?.level).toBe('snapshot');
        finds.push({session:mongo.BSON.EJSON.stringify(event.command.lsid),
          time:event.command.readConcern?.atClusterTime?.toString(),database:event.databaseName});
      });
      const snapshot=await captureSnapshotSource(reader,verify);
      expect(snapshot.data.products[0].name).toBe('Initial fixture');
      expect(snapshot.manifest.inventory.products.documents).toBe(1);
      expect(parseSnapshotManifest(snapshot.manifest)).toEqual(snapshot.manifest);
      expect(()=>parseDirectManifest(snapshot.manifest)).toThrow();
      expect(()=>parseSnapshotManifest({...snapshot.manifest,rawBytes:snapshot.manifest.rawBytes+1})).toThrow();
      expect(finds.map(record=>record.database)).toEqual(Array(12).fill('priyopet'));
      for(const scan of [finds.slice(0,6),finds.slice(6)]){
        expect(new Set(scan.map(record=>record.session)).size).toBe(1);
        expect(scan[0].time).toBeUndefined();
        expect(scan[1].time).toBeDefined();
        expect(new Set(scan.slice(1).map(record=>record.time)).size).toBe(1);
      }
      await admin.db('otherDatabase').collection('unrelated').insertOne({ok:true});
      await expect(verifySnapshotSource(reader,verify,snapshot.manifest)).resolves.toBeUndefined();
      await db.collection('products').createIndex({name:1});
      await expect(verifySnapshotSource(reader,verify,snapshot.manifest)).rejects.toThrow('content or source identity changed');
      let checks=0;
      await expect(captureSnapshotSource(reader,async()=>{
        if(++checks===2)await db.collection('products').updateOne({},{$set:{name:'Same count, different bytes'}});
        return verify();
      })).rejects.toThrow('content or source identity changed');
      await admin.db('admin').command({updateUser:'fixtureReader',roles:[{role:'read',db:'priyopet'},{role:'read',db:'otherDatabase'}]});
      await expect(verify()).rejects.toThrow('exactly read on priyopet');
    }finally{
      await Promise.all([admin.close(),reader.close()]);
      await replica.stop();
    }
  });
});
