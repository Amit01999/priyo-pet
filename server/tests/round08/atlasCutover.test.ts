import {mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {mongo} from 'mongoose';
import {MongoMemoryReplSet,MongoMemoryServer} from 'mongodb-memory-server';
import {describe,expect,it} from 'vitest';
import {inspectAtlasExceptions,type AtlasData} from '../../scripts/atlas-conversion.js';
import {readOnlyAtlasRoles,validateManualAtlasFence,validateSingleAtlasFence,writableAtlasPrincipals,type AtlasUser} from '../../scripts/atlas-writer-fence.js';
import {validateAtlasDispositions,verifyRecordedAtlasDispositions,writeAtlasDispositionEvidence} from '../../scripts/atlas-dispositions.js';
import {captureDirectSource,directApproval,parseDirectManifest,verifyDirectSource} from '../../scripts/atlas-direct-source.js';

function account(username:string,roleName:string,cluster='fixture'):AtlasUser {
  return {username,databaseName:'admin',roles:[{roleName,databaseName:'priyopet'}],scopes:[{type:'CLUSTER',name:cluster}]};
}

function operatorProof(firstAt:number,lastAt:number,users:AtlasUser[]){
  const observation=(timestamp:number)=>({checkedAt:new Date(timestamp).toISOString(),totalUsers:users.length,users,
    activeWrites:0,activeWriterSessions:0,maintenanceEnforced:true,
    coverage:{legacyApi:true,backgroundWorkers:true,scheduledJobs:true,interactiveWriters:true,atlasProjectAccess:true}});
  return {mode:'manual-ui-single',projectId:'a'.repeat(24),clusterId:'fixture-cluster',clusterName:'fixture',
    sourceHost:'example-test.mongodb.net',database:'priyopet',releaseSha:'b'.repeat(40),ticket:'FIXTURE-2',
    operator:'Fixture Operator',freezeStartedAt:new Date(firstAt-1000).toISOString(),topology:{kind:'replica-set',name:'fixture'},
    observations:[observation(firstAt),observation(lastAt)]};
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

  it('requires recorded dispositions before importing a rehearsal that retained legacy exceptions',async()=>{
    const temporary=await mkdtemp(join(tmpdir(),'priyopet-reviewed-dispositions-'));
    const dir=await realpath(temporary);
    const digest='a'.repeat(64);
    const source='b'.repeat(24);
    const sale='c'.repeat(24);
    const image='d'.repeat(24);
    const file=join(dir,'disposition-record.json');
    try{
      await writeAtlasDispositionEvidence(dir,digest,{orphanCarts:[{sourceId:source}],
        sales:[{id:sale,notes:['unresolved_original_inventory']}],unconfirmedImages:[{sourceProduct:image,position:0}]});
      await expect(verifyRecordedAtlasDispositions(dir,digest)).rejects.toThrow();
      const plan={archiveSha256:digest,reviewed:true,operator:'Fixture Operator',ticket:'FIXTURE-REVIEW',recordedAt:new Date().toISOString(),
        dispositions:[{source,kind:'orphan-cart',disposition:'retain-restricted'},{source:sale,kind:'inventory-hold',disposition:'retain-stock-hold'},
          {source:image,kind:'unverified-image',position:0,disposition:'preserve-url-no-cleanup'}]};
      await writeFile(file,JSON.stringify({...plan,dispositions:plan.dispositions.slice(0,2)}));
      await expect(verifyRecordedAtlasDispositions(dir,digest)).rejects.toThrow('match the archived evidence');
      await writeFile(file,JSON.stringify(plan));
      await expect(verifyRecordedAtlasDispositions(dir,digest)).resolves.toBeUndefined();
      await expect(verifyRecordedAtlasDispositions(dir,'e'.repeat(64))).rejects.toThrow('approved digest');
    }finally{await rm(temporary,{recursive:true,force:true});}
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

  it('requires explicit single-operator evidence, stable inventory, a live reader and the bound release',()=>{
    const fixed=Date.parse('2026-05-07T11:00:00.000Z');
    const uri='mongodb+srv://fixtureReader@example-test.mongodb.net/priyopet';
    const proof=operatorProof(fixed-300_000,fixed-10_000,[account('fixtureReader','read'),account('other','readWrite','unrelated')]);
    const approval={ticket:proof.ticket,releaseSha:proof.releaseSha};
    const status={authInfo:{authenticatedUsers:[{user:'fixtureReader',db:'admin'}],authenticatedUserRoles:[{role:'read',db:'priyopet'}]}};
    const hello={isWritablePrimary:true,setName:'fixture'};
    const validate=(evidence:unknown)=>validateSingleAtlasFence(uri,evidence,status,hello,approval,fixed);
    const accepted=validate(proof);
    expect(accepted).toMatchObject({principals:2,writable:0});
    const [initial,current]=proof.observations;
    expect(validate({...proof,observations:[initial,{...current,checkedAt:new Date(fixed-1000).toISOString(),users:[...current.users].reverse()}]}).fingerprint)
      .toBe(accepted.fingerprint);
    expect(()=>validate({...proof,reviewer:proof.operator})).toThrow();
    expect(()=>validate({...proof,observations:[initial,{...current,activeWrites:1}]})).toThrow();
    expect(()=>validate({...proof,observations:[initial,{...current,activeWriterSessions:1}]})).toThrow();
    expect(()=>validate({...proof,observations:[initial,{...current,coverage:{...current.coverage,backgroundWorkers:false}}]})).toThrow();
    expect(()=>validate({...proof,observations:[initial,{...current,totalUsers:9}]})).toThrow('complete observations');
    expect(()=>validate({...proof,observations:[initial,{...current,users:[account('fixtureReader','read'),account('unexpected','read')]}]})).toThrow('inventory changed');
    expect(()=>validate({...proof,observations:[initial,{...current,users:[account('fixtureReader','read'),account('writer','writeCustomRole')]}]})).toThrow('write-capable');
    expect(()=>validateSingleAtlasFence(uri,proof,status,hello,{...approval,releaseSha:'c'.repeat(40)},fixed)).toThrow('exact release');
    expect(()=>validateSingleAtlasFence(uri,proof,status,hello,approval,fixed+31*60_000)).toThrow('current writer');
    expect(()=>validateSingleAtlasFence(uri,proof,status,{...hello,setName:'wrong'},approval,fixed)).toThrow('topology');
    expect(()=>validateSingleAtlasFence(uri,proof,status,{...hello,isWritablePrimary:false},approval,fixed)).toThrow();
  });

  it('binds the approval to a real isolated Mongo reader and rejects a writer or changed source bytes',async()=>{
    const password=randomBytes(24).toString('hex');
    const replica=await MongoMemoryReplSet.create({binary:{version:'7.0.24'},replSet:{name:'fixture',count:1,
      auth:{enable:true,force:true,customRootName:'fixtureRoot',customRootPwd:password}}});
    const admin=new mongo.MongoClient(replica.getUri('priyopet'),{auth:{username:'fixtureRoot',password},authSource:'admin'});
    const reader=new mongo.MongoClient(replica.getUri('priyopet'),{auth:{username:'fixtureReader',password},authSource:'admin',retryWrites:false});
    try{
      const db=admin.db('priyopet');
      for(const name of ['admins','appointments','campaigns','customers','orders','products'])await db.createCollection(name);
      await db.collection('products').insertOne({name:'Initial synthetic item'});
      await admin.db('admin').command({createUser:'fixtureReader',pwd:password,roles:[{role:'read',db:'priyopet'}]});
      const now=Date.now();
      const proof=operatorProof(now-4000,now-1000,[account('fixtureReader','read')]);
      const uri='mongodb+srv://fixtureReader@example-test.mongodb.net/priyopet';
      const fence=async()=>validateSingleAtlasFence(uri,proof,await reader.db('admin').command({connectionStatus:1}),
        await reader.db('admin').command({hello:1}),{ticket:proof.ticket,releaseSha:proof.releaseSha});
      const capture=await captureDirectSource(reader.db('priyopet'),fence);
      await admin.db('admin').command({updateUser:'fixtureReader',roles:[{role:'readWrite',db:'priyopet'}]});
      await expect(fence()).rejects.toThrow('only the source database read role');
      await admin.db('admin').command({updateUser:'fixtureReader',roles:[{role:'read',db:'priyopet'}]});
      await db.collection('products').updateOne({},{$set:{name:'Edited synthetic item'}});
      await expect(verifyDirectSource(reader.db('priyopet'),fence,capture.manifest)).rejects.toThrow('content changed');
    }finally{
      await Promise.all([admin.close(),reader.close()]);
      await replica.stop();
    }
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
