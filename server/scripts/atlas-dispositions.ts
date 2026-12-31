import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { parseEnv } from 'node:util';
import { z } from 'zod';

const objectId=z.string().regex(/^[a-f0-9]{24}$/);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const finding=z.object({kind:z.enum(['orphan-cart','inventory-hold','unverified-image']),source:objectId,
  position:z.number().int().nonnegative().optional()}).strict();
const reviewed=z.object({archiveSha256:digest,reviewed:z.literal(true),operator:z.string().trim().min(3).max(120),
  ticket:z.string().trim().regex(/^[a-zA-Z0-9_-]{3,80}$/),dispositions:z.array(finding.extend({
    disposition:z.enum(['retain-restricted','retain-stock-hold','preserve-url-no-cleanup']),
  }).strict()).min(1).max(10000)}).strict();
type Finding=z.infer<typeof finding>;
const requiredDisposition={'orphan-cart':'retain-restricted','inventory-hold':'retain-stock-hold','unverified-image':'preserve-url-no-cleanup'} as const;
const key=(row:Finding)=>JSON.stringify([row.kind,row.source,row.position??null]);

export function validateAtlasDispositions(input:unknown, archiveSha256:string, findings:readonly Finding[]) {
  const plan=reviewed.parse(input);
  const expected=new Set(findings.map(key));
  const actual=new Set(plan.dispositions.map(key));
  if(plan.archiveSha256!==archiveSha256||actual.size!==plan.dispositions.length||actual.size!==expected.size||
    plan.dispositions.some(row=>!expected.has(key(row))||row.disposition!==requiredDisposition[row.kind]))
    throw new Error('The disposition must match the archived evidence and safe treatment for each case');
  return plan;
}

const evidence=z.object({archiveSha256:digest,findings:z.array(finding)}).strict();

export async function recordAtlasDispositions(restoredName:string,env=process.env) {
  if(!/^(?:restored|direct|direct-run|snapshot|export)-[a-zA-Z0-9]{6}$/.test(restoredName))throw new Error('Select a restricted migration review directory');
  const root=await realpath(resolve('postgres.local','atlas-round93'));
  const directory=await realpath(join(root,restoredName));
  if(dirname(directory)!==root)throw new Error('Review is outside the protected archive directory');
  const proof=evidence.parse(JSON.parse(await readFile(join(directory,'disposition-evidence.json'),'utf8')));
  const input=parseEnv(await readFile(join(directory,'reviewer.local.env'),'utf8'));
  if(env.PRIYOPET_ATLAS_EXCEPTION_REVIEW_APPROVED!==proof.archiveSha256)
    throw new Error('The review requires explicit authorization bound to this archive');
  const plan=validateAtlasDispositions(JSON.parse(input.DISPOSITIONS_JSON??''),proof.archiveSha256,proof.findings);
  const payload={...plan,recordedAt:new Date().toISOString()};
  const output=JSON.stringify(payload,null,2);
  await writeFile(join(directory,'disposition-record.json'),output,{flag:'wx',mode:0o600});
  return {recorded:true,dispositions:plan.dispositions.length,receiptSha256:createHash('sha256').update(output).digest('hex')};
}

export async function verifyRecordedAtlasDispositions(directory:string,digestValue:string) {
  const evidenceFile=join(directory,'disposition-evidence.json');
  if(await realpath(evidenceFile)!==evidenceFile)throw new Error('Unexpected frozen-source disposition evidence location');
  const proof=evidence.parse(JSON.parse(await readFile(evidenceFile,'utf8')));
  if(proof.archiveSha256!==digestValue)throw new Error('Frozen-source disposition evidence does not match the approved digest');
  if(!proof.findings.length)return;
  const decisionFile=join(directory,'disposition-record.json');
  if(await realpath(decisionFile)!==decisionFile)throw new Error('Unexpected frozen-source disposition record location');
  const {recordedAt,...plan}=JSON.parse(await readFile(decisionFile,'utf8'));
  z.string().datetime().parse(recordedAt);
  validateAtlasDispositions(plan,digestValue,proof.findings);
}

export async function writeAtlasDispositionEvidence(directory:string,archiveSha256:string,review:{orphanCarts:{sourceId:unknown}[];
  sales:{id:string;notes:string[]}[];unconfirmedImages:{sourceProduct:unknown;position:number}[]},reuseChecked=false) {
  const proposed=evidence.parse({archiveSha256,findings:[
    ...review.orphanCarts.filter(row=>objectId.safeParse(row.sourceId).success).map(row=>({kind:'orphan-cart',source:row.sourceId})),
    ...review.sales.filter(row=>objectId.safeParse(row.id).success&&row.notes.includes('unresolved_original_inventory'))
      .map(row=>({kind:'inventory-hold',source:row.id})),
    ...review.unconfirmedImages.filter(row=>objectId.safeParse(row.sourceProduct).success)
      .map(row=>({kind:'unverified-image',source:row.sourceProduct,position:row.position})),
  ]});
  const file=join(directory,'disposition-evidence.json');
  const payload=JSON.stringify(proposed,null,2);
  try{
    await writeFile(file,payload,{flag:'wx',mode:0o600});
  }catch(error){
    if(!reuseChecked||!(error instanceof Error)||!('code' in error)||error.code!=='EEXIST'||
      await realpath(file)!==file||await readFile(file,'utf8')!==payload)throw error;
  }
}
