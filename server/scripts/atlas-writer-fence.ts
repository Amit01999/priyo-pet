import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { mongo } from 'mongoose';
import { z } from 'zod';

const exec = promisify(execFile);
const database = 'priyopet';
const account = z.object({
  username: z.string().min(1), databaseName: z.string().min(1),
  roles: z.array(z.object({ roleName: z.string().min(1), databaseName: z.string().min(1), collectionName: z.string().optional() })),
  scopes: z.array(z.object({ name: z.string().min(1), type: z.string().min(1) })).default([]),
});
const usersPage = z.object({ totalCount: z.number().int().nonnegative(), results: z.array(account) });
const clusterResponse = z.object({ id: z.string().min(1), groupId: z.string().min(1), name: z.string().min(1),
  stateName: z.literal('IDLE'), connectionStrings: z.object({ standardSrv: z.string().min(1) }) });
const settings = z.object({
  PRIYOPET_ATLAS_CLI: z.string().min(1), PRIYOPET_ATLAS_READ_PROFILE: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  PRIYOPET_ATLAS_PROJECT: z.string().regex(/^[a-f0-9]{24}$/), PRIYOPET_ATLAS_CLUSTER: z.string().regex(/^[A-Za-z0-9-]{1,80}$/),
  PRIYOPET_ATLAS_SOURCE_HOST: z.string().regex(/^[a-z0-9.-]+\.mongodb\.net$/),
});

const manualScope = z.object({
  projectId:z.string().regex(/^[a-f0-9]{24}$/), clusterId:z.string().min(1).max(120), clusterName:z.string().min(1).max(80),
  sourceHost:z.string().regex(/^[a-z0-9.-]+\.mongodb\.net$/), database:z.literal(database),
  ticket:z.string().trim().min(1).max(160), operator:z.string().trim().min(1).max(160), freezeStartedAt:z.string().datetime(),
});
const manualReview = manualScope.extend({
  reviewer:z.string().trim().min(1).max(160), checkedAt:z.string().datetime(),
  uiInventoryComplete:z.literal(true),trafficAndJobsDrained:z.literal(true),
  users:z.array(account).min(1).max(500),
}).strict();
const observation = z.object({
  checkedAt:z.string().datetime(), totalUsers:z.number().int().min(1).max(500), users:z.array(account).min(1).max(500),
  activeWrites:z.literal(0), activeWriterSessions:z.literal(0), maintenanceEnforced:z.literal(true),
  coverage:z.object({legacyApi:z.literal(true),backgroundWorkers:z.literal(true),scheduledJobs:z.literal(true),
    interactiveWriters:z.literal(true),atlasProjectAccess:z.literal(true)}).strict(),
}).strict();
const singleReview=manualScope.extend({
  mode:z.literal('manual-ui-single'), releaseSha:z.string().regex(/^[a-f0-9]{40}$/),
  topology:z.discriminatedUnion('kind',[
    z.object({kind:z.literal('replica-set'),name:z.string().min(1).max(128)}).strict(),
    z.object({kind:z.literal('mongos')}).strict(),
  ]), observations:z.tuple([observation,observation]),
}).strict();
const roles = z.array(z.object({role:z.string(),db:z.string()})).min(1);
const sourceStatus = z.object({authInfo:z.object({authenticatedUsers:z.array(z.object({user:z.string(),db:z.string()})).length(1),
  authenticatedUserRoles:roles})});

function approvedManualSource(uri:string,sourceHost:string){
  const origin=new URL(uri);
  if(origin.protocol!=='mongodb+srv:'||origin.hostname!==sourceHost||origin.pathname!==`/${database}`)
    throw new Error('Manual Atlas review does not match the configured source');
  return origin;
}

function verifyInventory(users:readonly AtlasUser[],clusterName:string){
  const keys=users.map(user=>JSON.stringify([user.databaseName,user.username]));
  if(new Set(keys).size!==keys.length||writableAtlasPrincipals(users,clusterName).length)
    throw new Error('Manual Atlas review shows incomplete or write-capable database principals');
  return createHash('sha256').update(JSON.stringify(users.map(user=>JSON.stringify([
    user.databaseName,user.username,user.roles.map(role=>JSON.stringify([
      role.roleName,role.databaseName,role.collectionName??null,
    ])).sort(),user.scopes.map(scope=>JSON.stringify([scope.type,scope.name])).sort(),
  ])).sort())).digest('hex');
}

export function validateAtlasSourceReader(origin:URL,connectionStatus:unknown){
  const {authInfo:status}=sourceStatus.parse(connectionStatus);
  const source=status.authenticatedUsers[0];
  if(source.user!==decodeURIComponent(origin.username)||
      status.authenticatedUserRoles.some(role=>role.role!=='read'||role.db!==database))
    throw new Error('Manual Atlas review requires the existing extraction identity to have only the source database read role');
  return source;
}

function verifyReader(origin:URL,users:readonly AtlasUser[],clusterName:string,connectionStatus:unknown){
  const source=validateAtlasSourceReader(origin,connectionStatus);
  const applicable=users.find(user=>user.username===source.user&&user.databaseName===source.db&&
    (!user.scopes.length||user.scopes.some(scope=>scope.type==='CLUSTER'&&scope.name===clusterName)));
  if(!applicable||applicable.roles.length!==1||applicable.roles[0].roleName!=='read'||applicable.roles[0].databaseName!==database||
      applicable.roles[0].collectionName)
    throw new Error('Manual Atlas review requires the existing extraction identity to have only the source database read role');
  return source;
}

export function validateManualAtlasFence(uri:string, evidence:unknown, connectionStatus:unknown, now=Date.now()) {
  const proof=manualReview.parse(evidence);
  const origin=approvedManualSource(uri,proof.sourceHost);
  if(proof.operator.toLowerCase()===proof.reviewer.toLowerCase()||Date.parse(proof.freezeStartedAt)>Date.parse(proof.checkedAt)||
      now-Date.parse(proof.checkedAt)>2*60*60_000||Date.parse(proof.checkedAt)>now)
    throw new Error('Manual Atlas review has expired or the approved source and reviewers do not match');
  verifyInventory(proof.users,proof.clusterName);
  verifyReader(origin,proof.users,proof.clusterName,connectionStatus);
  const fingerprint=createHash('sha256').update(JSON.stringify(['manual-ui',proof.projectId,proof.clusterId,origin.hostname,database,
    proof.ticket,proof.freezeStartedAt])).digest('hex');
  return {fingerprint,checkedAt:proof.checkedAt,writable:0,principals:proof.users.length};
}

const welcome=z.object({isWritablePrimary:z.literal(true),setName:z.string().optional(),msg:z.string().optional()});

export function validateSingleAtlasFence(uri:string,evidence:unknown,connectionStatus:unknown,hello:unknown,
  approval:{ticket?:string;releaseSha?:string},now=Date.now()){
  const proof=singleReview.parse(evidence);
  const origin=approvedManualSource(uri,proof.sourceHost);
  if(approval.ticket!==proof.ticket||approval.releaseSha!==proof.releaseSha)
    throw new Error('Manual Atlas review requires the approved maintenance ticket and exact release revision');
  const [initial,current]=proof.observations;
  const firstAt=Date.parse(initial.checkedAt), lastAt=Date.parse(current.checkedAt);
  if(Date.parse(proof.freezeStartedAt)>firstAt||firstAt>=lastAt||now-lastAt>30*60_000||lastAt>now||
      initial.totalUsers!==initial.users.length||current.totalUsers!==current.users.length)
    throw new Error('Manual Atlas review needs two complete observations and a current writer check');
  const currentInventory=verifyInventory(current.users,proof.clusterName);
  if(verifyInventory(initial.users,proof.clusterName)!==currentInventory)
    throw new Error('Manual Atlas review shows the database principal inventory changed after the freeze');
  const reader=verifyReader(origin,current.users,proof.clusterName,connectionStatus);
  const server=welcome.parse(hello);
  if(proof.topology.kind==='replica-set'?server.setName!==proof.topology.name||server.msg==='isdbgrid':server.msg!=='isdbgrid')
    throw new Error('Manual Atlas review does not match the connected primary topology');
  const fingerprint=createHash('sha256').update(JSON.stringify(['manual-ui-single-v1',proof.projectId,proof.clusterId,
    proof.clusterName,origin.hostname,database,proof.ticket,proof.operator,proof.freezeStartedAt,proof.releaseSha,
    proof.topology,currentInventory,reader])).digest('hex');
  return {fingerprint,checkedAt:current.checkedAt,writable:0,principals:current.users.length};
}

async function inspectManualAtlasFence(uri:string,env:NodeJS.ProcessEnv,readClient?:mongo.MongoClient) {
  const parent=await realpath(resolve('postgres.local'));
  const root=await realpath(join(parent,'atlas-round93'));
  const single=env.PRIYOPET_ATLAS_FENCE_MODE==='manual-ui-single';
  const path=join(root,single?'single-operator-writer-review.json':'manual-writer-review.json');
  if(dirname(root)!==parent||!(await lstat(path)).isFile())throw new Error('Manual Atlas review must be a regular protected file');
  const evidence=(single?singleReview:manualReview).parse(JSON.parse(await readFile(path,'utf8')));
  approvedManualSource(uri,evidence.sourceHost);
  const approval={ticket:env.PRIYOPET_ATLAS_FREEZE_APPROVED_TICKET,releaseSha:env.PRIYOPET_ATLAS_APPROVED_RELEASE_SHA};
  if('releaseSha' in evidence&&(approval.ticket!==evidence.ticket||approval.releaseSha!==evidence.releaseSha))
    throw new Error('Manual Atlas review requires the approved maintenance ticket and exact release revision');
  const client = readClient??new mongo.MongoClient(uri,{retryWrites:false,readPreference:'primary',serverSelectionTimeoutMS:10_000,
    appName:'PriyoPetAtlasManualFenceRead'});
  try {
    const admin=client.db('admin');
    const status=await admin.command({connectionStatus:1});
    return single?validateSingleAtlasFence(uri,evidence,status,await admin.command({hello:1}),approval):
      validateManualAtlasFence(uri,evidence,status);
  } finally {if(!readClient)await client.close();}
}

export type AtlasUser = z.infer<typeof account>;

export function readOnlyAtlasRoles(user:AtlasUser,cluster:string) {
  if(user.scopes.length!==1||user.scopes[0].type!=='CLUSTER'||user.scopes[0].name!==cluster)
    throw new Error('A shared Atlas principal requires separate operator review');
  const replacement=user.roles.map(role=>{
    if(role.roleName==='readWrite'&&role.databaseName===database&&!role.collectionName)
      return {...role,roleName:'read'};
    if(role.roleName==='read'||role.roleName==='readAnyDatabase'||
       role.roleName==='readWrite'&&!['admin',database].includes(role.databaseName)) return role;
    throw new Error('A custom or elevated Atlas role requires separate operator review');
  });
  return [...new Map(replacement.map(role=>[JSON.stringify([role.roleName,role.databaseName,role.collectionName??'']),role])).values()];
}

// Unknown and custom roles fail closed. Cluster-scoped users on other MongoDB clusters are excluded.
export function writableAtlasPrincipals(users: readonly AtlasUser[], cluster: string) {
  return users.filter(user => {
    if (user.scopes.length && user.scopes.every(scope => scope.type === 'CLUSTER' && scope.name !== cluster)) return false;
    return user.roles.some(role => {
      if (role.roleName === 'read' || role.roleName === 'readAnyDatabase') return false;
      if (role.roleName === 'readWrite' && !['admin', database].includes(role.databaseName)) return false;
      return true;
    });
  });
}

export async function inspectAtlasFence(uri: string, env = process.env,readClient?:mongo.MongoClient) {
  if(['manual-ui','manual-ui-single'].includes(env.PRIYOPET_ATLAS_FENCE_MODE??'')) return inspectManualAtlasFence(uri,env,readClient);
  if(env.PRIYOPET_ATLAS_FENCE_MODE&&env.PRIYOPET_ATLAS_FENCE_MODE!=='atlas-cli')
    throw new Error('Unsupported Atlas writer review mode');
  const input = settings.parse(env);
  const origin = new URL(uri);
  if (origin.protocol !== 'mongodb+srv:' || origin.hostname !== input.PRIYOPET_ATLAS_SOURCE_HOST || origin.pathname !== `/${database}`)
    throw new Error('Atlas source is outside the approved freeze scope');
  const cli = await realpath(input.PRIYOPET_ATLAS_CLI);
  const args = ['--projectId', input.PRIYOPET_ATLAS_PROJECT, '--profile', input.PRIYOPET_ATLAS_READ_PROFILE, '--output', 'json'];
  const read = async (...command: string[]) => JSON.parse((await exec(cli, [...command, ...args],
    { windowsHide: true, timeout: 30_000, maxBuffer: 8_000_000 })).stdout) as unknown;
  const cluster = clusterResponse.parse(await read('clusters', 'describe', input.PRIYOPET_ATLAS_CLUSTER));
  if (cluster.groupId !== input.PRIYOPET_ATLAS_PROJECT || cluster.name !== input.PRIYOPET_ATLAS_CLUSTER ||
      new URL(cluster.connectionStrings.standardSrv).hostname !== origin.hostname) throw new Error('Atlas cluster identity did not match the source');
  const users = new Map<string, AtlasUser>();
  let expected: number | undefined;
  for (let page = 1; page <= 50; page++) {
    const response = usersPage.parse(await read('dbusers', 'list', '--limit', '100', '--page', String(page)));
    expected ??= response.totalCount;
    if (response.totalCount !== expected || (!response.results.length && users.size < expected)) throw new Error('Atlas writer inventory changed while paging');
    for (const user of response.results) {
      const identity = JSON.stringify([user.databaseName,user.username]);
      if (users.has(identity)) throw new Error('Atlas writer inventory contains duplicate principals');
      users.set(identity,user);
    }
    if (users.size === expected) break;
  }
  if (!expected || users.size !== expected || ![...users.values()].some(user=>user.username===decodeURIComponent(origin.username)))
    throw new Error('Atlas writer inventory is incomplete or does not include the archive reader');
  const writable = writableAtlasPrincipals([...users.values()],cluster.name).length;
  const fingerprint = createHash('sha256').update(JSON.stringify([cluster.groupId,cluster.id,origin.hostname,database])).digest('hex');
  return { fingerprint, checkedAt: new Date().toISOString(), writable, principals:users.size };
}

export async function requireAtlasFence(uri: string, env = process.env,readClient?:mongo.MongoClient) {
  const fence = await inspectAtlasFence(uri,env,readClient);
  if (fence.writable) throw new Error('Atlas still has write-capable database principals');
  return fence;
}
