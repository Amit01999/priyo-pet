import { afterAll, beforeAll, expect, it } from 'vitest';
import { createCampaign5Fixture, day, inputFor, type Campaign5Fixture } from './campaign5Fixture.js';
import { simple } from './commerceFixture.js';
import { fileAssets } from '../../src/db/postgres/assets/lifecycle.js';

let f: Campaign5Fixture;
beforeAll(async () => { f = await createCampaign5Fixture(); });
afterAll(() => f?.cleanup());

it('measures selected appointment, export, lookup and asset query plans with synthetic data', async () => {
  const c = await f.campaign('query-plan-campaign');
  const t = `"${f.campaignNs}"`;
  const catalog = `"${f.namespace}"`;
  const files = `"${f.filesNs}"`;
  await f.appointments.register(c.slug,inputFor('Current query fixture',1));
  const { rows: [slot] } = await f.pool.query<{ id: string }>(`select id from ${t}.campaign_days where campaign_id=$1 and local_date=$2`,[c.id,day]);
  await f.pool.query(`WITH seq AS (select n, lpad(to_hex(n),24,'0') oid from generate_series(1,2000) g(n)),
    inserted AS (insert into ${t}.appointments(public_id,legacy_id,campaign_id,day_id,slot_number,local_time,guardian_name,
      guardian_phone,pet_name,applicant_snapshot,source,status,active,ticket_reference,created_at)
      select oid,oid,$1,$2,1,'09:00',case when n=1699 then 'Pinpoint Historical' else 'Historical Fixture' end,
      '01700000000','Historical pet','{}','public','Cancelled',false,oid,now()- n * interval '1 min' from seq returning id,public_id)
    insert into ${t}.campaign_payment_claims(appointment_id,campaign_id,reference,normalized_reference,amount_minor,status,active_claim)
    select id,$1,'PLAN-'||public_id,'PLAN-'||public_id,7000,'Pending Verification',false from inserted`,[c.id,slot.id]);
  const product = await f.catalogue.createProduct(f.staff,{ ...simple,name:'Asset lookup fixture' });
  await f.pool.query(`insert into ${catalog}.product_images (product_id,position,url)
      select id,n,'https://fake.example.test/fixture-'||n from ${catalog}.products cross join generate_series(1,1500) g(n) where public_id=$1`,[product._id]);
  const assets = fileAssets(f.repo,{ confirmDraft: async (token) => ({ provider:'synthetic',publicId:token,url:`https://fake.example.test/${token}` }),
    remove:async () => 'removed',presence:async () => 'absent' });
  const saved = await assets.registerDraft(f.staff,'queued-query-fixture');
  await assets.queue(f.staff,saved.id);
  for (const table of [`${t}.appointments`,`${t}.campaign_payment_claims`,`${t}.campaign_slot_claims`,`${catalog}.product_images`,`${files}.asset_cleanup`])
    await f.pool.query(`VACUUM ANALYZE ${table}`);
  async function plan(label: string, statement: string, values: string[]) {
    const { rows } = await f.pool.query<{ 'QUERY PLAN': { Plan: { 'Node Type': string }; 'Execution Time': number }[] }>(
      `EXPLAIN (ANALYZE, FORMAT JSON) ${statement}`,values);
    const answer = rows[0]['QUERY PLAN'][0];
    const indexes = JSON.stringify(answer.Plan).match(/"Index Name":"([^"]+)"/g)?.join(' ') ?? answer.Plan['Node Type'];
    console.info(`${label} ${indexes} (${answer['Execution Time']} ms)`);
    return indexes;
  }
  await plan('Campaign availability', `select * from ${t}.campaign_slot_claims where day_id=$1`,[slot.id]);
  await plan('Daily appointment count', `select count(*) from ${t}.appointments where campaign_id=$1 and day_id=$2 and active`,[c.id,slot.id]);
  expect(await plan('Guardian substring', `select * from ${t}.appointments where guardian_name ilike $1`,['%PINPOINT%'])).toContain('campaign_guardian_search_ix');
  expect(await plan('Normalized payment reference', `select * from ${t}.campaign_payment_claims where normalized_reference=$1`,[`PLAN-${(1699).toString(16).padStart(24,'0')}`])).toContain('campaign_reference_lookup_ix');
  await plan('Dashboard status totals', `select status,count(*) from ${t}.appointments where campaign_id=$1 group by status`,[c.id]);
  await plan('Export ordering', `select * from ${t}.appointments where campaign_id=$1 and status='Cancelled' order by created_at desc,public_id desc`,[c.id]);
  expect(await plan('Linked product asset', `select count(*) from ${catalog}.product_images where detached_at is null and url=$1`,['https://fake.example.test/fixture-1499'])).toContain('files_current_product_image_url_ix');
  await plan('Cleanup eligibility', `select * from ${files}.asset_cleanup where state=$1 order by updated_at`,['Queued']);
  expect((await f.reads.list(f.staff,c.slug,{ search:'PINPOINT' })).total).toBe(1);
  expect((await f.reads.dashboard(f.staff,c.slug)).totalApplications).toBe(2001);
}, 45_000);
