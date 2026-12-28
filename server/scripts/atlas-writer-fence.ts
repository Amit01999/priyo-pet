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

const manualReview = z.object({
  projectId:z.string().regex(/^[a-f0-9]{24}$/), clusterId:z.string().min(1).max(120), clusterName:z.string().min(1).max(80),
  sourceHost:z.string().regex(/^[a-z0-9.-]+\.mongodb\.net$/), database:z.literal(database),
  ticket:z.string().trim().min(1).max(160), operator:z.string().trim().min(1).max(160), reviewer:z.string().trim().min(1).max(160),
  freezeStartedAt:z.string().datetime(),checkedAt:z.string().datetime(),uiInventoryComplete:z.literal(true),trafficAndJobsDrained:z.literal(true),
  users:z.array(account).min(1).max(500),
}).strict();
const roles = z.array(z.object({role:z.string(),db:z.string()})).min(1);
const sourceStatus = z.object({authInfo:z.object({authenticatedUsers:z.array(z.object({user:z.string(),db:z.string()})).length(1),
  authenticatedUserRoles:roles})});

export function validateManualAtlasFence(uri:string, evidence:unknown, connectionStatus:unknown, now=Date.now()) {
  const proof=manualReview.parse(evidence);
  const origin=new URL(uri);
  if(origin.protocol!=='mongodb+srv:'||origin.hostname!==proof.sourceHost||origin.pathname!==`/${database}`||
      proof.operator.toLowerCase()===proof.reviewer.toLowerCase()||
      Date.parse(proof.freezeStartedAt)>Date.parse(proof.checkedAt)||
      now-Date.parse(proof.checkedAt)>2*60*60_000||Date.parse(proof.checkedAt)>now)
    throw new Error('Manual Atlas review has expired or the approved source and reviewers do not match');
  const keys=proof.users.map(user=>JSON.stringify([user.databaseName,user.username]));
  if(new Set(keys).size!==keys.length||writableAtlasPrincipals(proof.users,proof.clusterName).length)
    throw new Error('Manual Atlas review shows incomplete or write-capable database principals');
  const {authInfo:status}=sourceStatus.parse(connectionStatus);
  const source=status.authenticatedUsers[0];
  const applicable=proof.users.find(user=>user.username===source.user&&user.databaseName===source.db&&
    (!user.scopes.length||user.scopes.some(scope=>scope.type==='CLUSTER'&&scope.name===proof.clusterName)));
  if(!applicable||source.user!==decodeURIComponent(origin.username)||
      status.authenticatedUserRoles.some(role=>role.role!=='read'||role.db!==database)||
      applicable.roles.length!==1||applicable.roles[0].roleName!=='read'||applicable.roles[0].databaseName!==database||
      applicable.roles[0].collectionName)
    throw new Error('Manual Atlas review requires the existing extraction identity to have only the source database read role');
  const fingerprint=createHash('sha256').update(JSON.stringify(['manual-ui',proof.projectId,proof.clusterId,origin.hostname,database,
    proof.ticket,proof.freezeStartedAt])).digest('hex');
  return {fingerprint,checkedAt:proof.checkedAt,writable:0,principals:proof.users.length};
}

async function inspectManualAtlasFence(uri:string) {
  const parent=await realpath(resolve('postgres.local'));
  const root=await realpath(join(parent,'atlas-round93'));
  const path=join(root,'manual-writer-review.json');
  if(dirname(root)!==parent||!(await lstat(path)).isFile())throw new Error('Manual Atlas review must be a regular protected file');
  const evidence=manualReview.parse(JSON.parse(await readFile(path,'utf8')));
  const parsed=new URL(uri);
  if(parsed.hostname!==evidence.sourceHost||parsed.pathname!==`/${database}`)
    throw new Error('Manual Atlas review does not match the configured source');
  const client = new mongo.MongoClient(uri,{retryWrites:false,readPreference:'primary',serverSelectionTimeoutMS:10_000,
    appName:'PriyoPetAtlasManualFenceRead'});
  try {
    const status=await client.db('admin').command({connectionStatus:1});
    return validateManualAtlasFence(uri,evidence,status);
  } finally {await client.close();}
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

export async function inspectAtlasFence(uri: string, env = process.env) {
  if(env.PRIYOPET_ATLAS_FENCE_MODE==='manual-ui') return inspectManualAtlasFence(uri);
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

export async function requireAtlasFence(uri: string, env = process.env) {
  const fence = await inspectAtlasFence(uri,env);
  if (fence.writable) throw new Error('Atlas still has write-capable database principals');
  return fence;
}
