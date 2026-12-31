import type { Pool } from 'pg';
import type { convertAtlas } from './atlas-conversion.js';

type Review=Awaited<ReturnType<typeof convertAtlas>>['review'];

export async function retainExportExceptions(pool:Pool,digest:string,review:Review,rawRecords:ReadonlyMap<string,Buffer>) {
  const classifications=[
    ['carts','orphan-cart',review.orphanCarts.map(row=>row.sourceId)],
    ['orders','inventory-hold',review.sales.filter(row=>row.notes.includes('unresolved_original_inventory')).map(row=>row.id)],
    ['products','unconfirmed-media',review.unconfirmedImages.map(row=>row.sourceProduct)],
  ] as const;
  const retained=[];
  for(const [collection,reason,ids] of classifications)for(const id of new Set(ids)){
    const raw=rawRecords.get(JSON.stringify([collection,id]));
    if(typeof id!=='string'||!raw)throw new Error('Atlas export could not locate retained exception BSON');
    retained.push({collection,reason,id,raw});
  }
  const counts={carts:0,orders:0,products:0};
  if(!retained.length)return counts;
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA IF NOT EXISTS priyopet_atlas_migration;
      REVOKE ALL ON SCHEMA priyopet_atlas_migration FROM PUBLIC;
      CREATE TABLE IF NOT EXISTS priyopet_atlas_migration.retained_documents (
        source_digest text NOT NULL CHECK(source_digest ~ '^[a-f0-9]{64}$'),
        source_collection text NOT NULL CHECK(source_collection IN ('carts','orders','products')),
        source_id text NOT NULL, reason text NOT NULL, document_bson bytea NOT NULL,
        recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY (source_digest,source_collection,source_id)
      ); REVOKE ALL ON priyopet_atlas_migration.retained_documents FROM PUBLIC`);
    const runtime=await client.query(`SELECT 1 FROM pg_roles WHERE rolname='priyopet_release_runtime'
      AND has_table_privilege(oid,'priyopet_atlas_migration.retained_documents','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')`);
    if(runtime.rowCount)throw new Error('Atlas export retained documents must be restricted from the application role');
    for(const row of retained){
      await client.query(`INSERT INTO priyopet_atlas_migration.retained_documents
        (source_digest,source_collection,source_id,reason,document_bson) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [digest,row.collection,row.id,row.reason,row.raw]);
      const stored=await client.query(`SELECT 1 FROM priyopet_atlas_migration.retained_documents
        WHERE source_digest=$1 AND source_collection=$2 AND source_id=$3 AND reason=$4 AND document_bson=$5`,
      [digest,row.collection,row.id,row.reason,row.raw]);
      if(stored.rowCount!==1)throw new Error('Atlas export retained exception BSON does not match');
      counts[row.collection]++;
    }
    const total=await client.query('SELECT count(*)::int AS n FROM priyopet_atlas_migration.retained_documents WHERE source_digest=$1',[digest]);
    if(total.rows[0].n!==retained.length)throw new Error('Atlas export retained exception counts do not match');
    await client.query('COMMIT');
    return counts;
  }catch(error){
    await client.query('ROLLBACK');
    throw error;
  }finally{client.release();}
}
