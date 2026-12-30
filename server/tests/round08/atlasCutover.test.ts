import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {mongo} from 'mongoose';
import {MongoMemoryServer} from 'mongodb-memory-server';
import {describe,expect,it} from 'vitest';
import {inspectAtlasExceptions,type AtlasData} from '../../scripts/atlas-conversion.js';
import {readOnlyAtlasRoles,validateManualAtlasFence,writableAtlasPrincipals,type AtlasUser} from '../../scripts/atlas-writer-fence.js';
import {validateAtlasDispositions} from '../../scripts/atlas-dispositions.js';
import {captureDirectSource,directApproval,parseDirectManifest,verifyDirectSource} from '../../scripts/atlas-direct-source.js';

function account(username:string,roleName:string,cluster='fixture'):AtlasUser {
  return {username,databaseName:'admin',roles:[{roleName,databaseName:'priyopet'}],scopes:[{type:'CLUSTER',name:cluster}]};
}

describe('Atlas writer cutover and exception handling',()=>{
  it('records only exact archive-bound dispositions and rejects an attempt to adopt an orphan or clear a hold',()=>{
    const archive='a'.repeat(64);
    const findings=[{kind:'orphan-cart' as const,source:'b'.repeat(24)},{kind:'inventory-hold' as const,source:'c'.repeat(24)}];
    const plan={archiveSha256:archive,reviewed:true,operator:'Fixture Operator',ticket:'EXAMPLE-01',dispositions:[
      {...findings[0],disposition:'retain-restricted'},{...findings[1],disposition:'retain-stock-hold'},
    ]};
    expect(validateAtlasDispositions(plan,archive,findings)).toEqual(plan);
    expect(()=>validateAtlasDispositions(plan,'f'.repeat(64),findings)).toThrow();
    expect(()=>validateAtlasDispositions({...plan,dispositions:[plan.dispositions[0],plan.dispositions[0]]},archive,findings)).toThrow();
    expect(()=>validateAtlasDispositions({...plan,dispositions:[{...plan.dispositions[0],disposition:'retain-stock-hold'},plan.dispositions[1]]},archive,findings)).toThrow();
  });
  it('blocks elevated roles and limits automatic role planning to an exclusive source cluster',()=>{
    const runtime=account('legacy','readWrite');
    const other=account('other','readWrite','isolated');
    const custom=account('unknown','someCustomRole');
    expect(writableAtlasPrincipals([runtime,other,custom],'fixture')).toEqual([runtime,custom]);
    expect(readOnlyAtlasRoles(runtime,'fixture')).toEqual([{databaseName:'priyopet',roleName:'read'}]);
    expect(()=>readOnlyAtlasRoles({...runtime,scopes:[...runtime.scopes,...other.scopes]},'fixture')).toThrow('shared');
    expect(()=>readOnlyAtlasRoles(custom,'fixture')).toThrow('operator review');
  });

  it('requires a current independently reviewed Atlas UI inventory and proves the source credential is read-only',()=>{
    const fixed=Date.parse('2026-05-07T11:00:00.000Z');
    const fixtureSource=new URL('mongodb+srv://example-test.mongodb.net/priyopet');
    fixtureSource.username='fixtureReader';
    const uri=fixtureSource.toString();
    const evidence={projectId:'a'.repeat(24),clusterId:'synthetic',clusterName:'fixture',sourceHost:'example-test.mongodb.net',
      database:'priyopet',ticket:'FIXTURE-1',operator:'Fixture One',reviewer:'Fixture Two',
      freezeStartedAt:'2026-05-07T09:00:00.000Z',checkedAt:'2026-05-07T10:45:00.000Z',
      uiInventoryComplete:true,trafficAndJobsDrained:true,users:[account('fixtureReader','read'),account('other','readWrite','unrelated')]};
    const status={authInfo:{authenticatedUsers:[{user:'fixtureReader',db:'admin'}],authenticatedUserRoles:[{role:'read',db:'priyopet'}]}};
    const accepted=validateManualAtlasFence(uri,evidence,status,fixed);
    expect(accepted).toMatchObject({principals:2,writable:0});
    expect(validateManualAtlasFence(uri,{...evidence,checkedAt:'2026-05-07T10:50:00.000Z'},status,fixed).fingerprint).toBe(accepted.fingerprint);
    expect(()=>validateManualAtlasFence(uri,{...evidence,users:[...evidence.users,account('worker','readWrite')]},status,fixed)).toThrow();
    expect(()=>validateManualAtlasFence(uri,{...evidence,users:[...evidence.users,evidence.users[0]]},status,fixed)).toThrow();
    expect(()=>validateManualAtlasFence(uri,{...evidence,ticket:'FIXTURE-2',reviewer:'Fixture One'},status,fixed)).toThrow();
    expect(()=>validateManualAtlasFence(uri,evidence,status,fixed+3*60*60_000)).toThrow();
    expect(()=>validateManualAtlasFence(uri,evidence,{authInfo:{...status.authInfo,
      authenticatedUserRoles:[{role:'readWrite',db:'priyopet'}]}},fixed)).toThrow();
    expect(()=>validateManualAtlasFence(uri.replace('example-test','elsewhere'),evidence,status,fixed)).toThrow();
  });

  it('revokes all rehearsal application writers including their existing connections, then restores the old roles',async()=>{
    const directory=await mkdtemp(join(tmpdir(),'priyopet-atlas-writer-'));
    const rootPassword=randomBytes(24).toString('hex');
    const applicationPassword=randomBytes(24).toString('hex');
    const daemon=await MongoMemoryServer.create({instance:{dbPath:directory,storageEngine:'wiredTiger'},
      auth:{enable:true,customRootName:'fixtureRoot',customRootPwd:rootPassword,force:true},binary:{version:'7.0.24'}});
    const address=daemon.getUri('priyopet');
    const auth=(name:string,password:string)=>new mongo.MongoClient(address,{auth:{username:name,password},authSource:'admin',retryWrites:false});
    const admin=auth('fixtureRoot',rootPassword);
    const users=[account('legacy_api','readWrite'),account('legacy_worker','readWrite')];
    const writers=users.map(user=>auth(user.username,applicationPassword));
    const collection=(client:mongo.MongoClient)=>client.db('priyopet').collection('fixture_write');
    try{
      for(const user of users)await admin.db('admin').command({createUser:user.username,pwd:applicationPassword,
        roles:user.roles.map(role=>({role:role.roleName,db:role.databaseName}))});
      await Promise.all(writers.map((writer,i)=>collection(writer).insertOne({step:'before',worker:i})));
      for(const user of users)await admin.db('admin').command({updateUser:user.username,
        roles:readOnlyAtlasRoles(user,'fixture').map(role=>({role:role.roleName,db:role.databaseName}))});
      await Promise.all(writers.map(writer=>expect(collection(writer).insertOne({step:'during'})).rejects.toMatchObject({code:13})));
      expect(await collection(writers[0]).countDocuments()).toBe(2);
      for(const user of users)await admin.db('admin').command({updateUser:user.username,
        roles:user.roles.map(role=>({role:role.roleName,db:role.databaseName}))});
      await Promise.all(writers.map((writer,i)=>collection(writer).insertOne({step:'rollback',worker:i})));
      expect(await collection(admin).countDocuments()).toBe(4);
    }finally{
      await Promise.all([...writers,admin].map(client=>client.close()));
      await daemon.stop({doCleanup:false,force:false});
      await rm(directory,{recursive:true,force:true});
    }
  });

  it('preserves restricted exception references without inferring a customer or provider asset',()=>{
    const payload = {customers:[{_id:'customer'}],carts:[{_id:'legacy-cart',customerId:'absent',items:[{}]}],
      products:[{_id:'product',images:['https://example.test/demo.jpg'],imagePublicIds:['unpaired']}],
      productimageassets:[],stockmovements:[]} as unknown as AtlasData;
    const result=inspectAtlasExceptions(payload);
    expect(result.orphanCarts).toEqual([{sourceId:'legacy-cart',missingCustomerId:'absent',lines:1}]);
    expect(result.images).toEqual([{sourceProduct:'product',position:0,code:'missing_paired_registration'}]);
    expect(result.counts).toEqual({orphanCarts:1,distinctMissingCustomers:1,unconfirmedImages:1,sourceMovements:0});
  });

  it('binds a direct import to the exact frozen BSON, indexes and reviewer fence without writing a data archive',async()=>{
    const daemon=await MongoMemoryServer.create({instance:{storageEngine:'wiredTiger'},binary:{version:'7.0.24'}});
    const client=new mongo.MongoClient(daemon.getUri('priyopet'),{retryWrites:false,readPreference:'primary'});
    try{
      const db=client.db('priyopet');
      const id=new mongo.ObjectId();
      for(const name of ['admins','appointments','campaigns','customers','orders','products'])
        await db.createCollection(name);
      await db.collection('products').insertOne({_id:id,amount:mongo.Decimal128.fromString('100.10'),name:'Synthetic product'});
      await db.collection('products').createIndex({name:1},{name:'fixture_product_name'});
      const fence=async()=>({fingerprint:'a'.repeat(64)});
      const result=await captureDirectSource(db,fence);
      expect(result.data.products).toEqual([{_id:id.toHexString(),amount:'100.10',name:'Synthetic product'}]);
      expect(result.manifest.inventory.products).toEqual({documents:1,indexes:2});
      expect(parseDirectManifest(result.manifest)).toEqual(result.manifest);
      expect(()=>parseDirectManifest({...result.manifest,rawBytes:result.manifest.rawBytes+1})).toThrow('did not match');
      expect(()=>directApproval(result.manifest,'b'.repeat(64))).toThrow('exact frozen-source digest');
      expect(()=>directApproval(result.manifest,result.manifest.approvedDigest)).not.toThrow();
      await expect(verifyDirectSource(db,fence,result.manifest)).resolves.toBeUndefined();
      await expect(verifyDirectSource(db,async()=>({fingerprint:'b'.repeat(64)}),result.manifest)).rejects.toThrow('identity changed');
      await db.collection('products').updateOne({_id:id},{$set:{name:'Same count, different content'}});
      await expect(verifyDirectSource(db,fence,result.manifest)).rejects.toThrow('content changed');
      const next=await captureDirectSource(db,fence);
      expect(next.manifest.approvedDigest).not.toBe(result.manifest.approvedDigest);
      await db.collection('products').dropIndex('fixture_product_name');
      await db.collection('products').createIndex({name:-1},{name:'fixture_product_name'});
      await expect(verifyDirectSource(db,fence,next.manifest)).rejects.toThrow('content changed');
      await db.createCollection('unclassified_fixture');
      await expect(captureDirectSource(db,fence)).rejects.toThrow('Unclassified Atlas collection');
    }finally{
      await client.close();
      await daemon.stop();
    }
  });
});
