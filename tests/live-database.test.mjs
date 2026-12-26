import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';

const root=new URL('../supabase/',import.meta.url);
test('clean PostgreSQL migration chain, atomic finance and recipient isolation',async()=>{
  const db=new PGlite({extensions:{pgcrypto}});
  try {
    // These are minimal Supabase platform substitutes. They exercise real PostgreSQL
    // SQL, constraints and policies, not remote Auth, Storage or provider delivery.
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth; CREATE SCHEMA storage;
      CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
      CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,owner uuid);
      CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE SQL IMMUTABLE AS $$ SELECT string_to_array(name,'/') $$;
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA auth,storage,public TO authenticated,anon;
    `);
    for(const file of ['schema.sql',...fs.readdirSync(new URL('migrations/',root)).sort().map(name=>'migrations/'+name)]) {
      await db.exec(fs.readFileSync(new URL(file,root),'utf8'));
    }
    const accountant='00000000-0000-0000-0000-000000000011', parentA='00000000-0000-0000-0000-000000000012', parentB='00000000-0000-0000-0000-000000000013', st='00000000-0000-0000-0000-000000000021', cl='00000000-0000-0000-0000-000000000022', sec='00000000-0000-0000-0000-000000000023', par='00000000-0000-0000-0000-000000000024';
    await db.exec(`
      insert into auth.users(id,email) values ('${accountant}','accounts@example.invalid'),('${parentA}','a@example.invalid'),('${parentB}','b@example.invalid');
      insert into profiles(id,email,full_name,role) values ('${accountant}','accounts@example.invalid','Test Accountant','accountant'),('${parentA}','a@example.invalid','Parent A','parent'),('${parentB}','b@example.invalid','Parent B','parent');
      insert into classes(id,name) values ('${cl}','Class VI');
      insert into sections(id,class_id,name) values ('${sec}','${cl}','A');
      insert into students(id,admission_number,full_name,date_of_birth,class_id,section_id) values ('${st}','TEST-1','Synthetic Student','2015-01-01','${cl}','${sec}');
      insert into parents(id,user_id,full_name,email,phone) values ('${par}','${parentA}','Parent A','a@example.invalid','0000000000');
      insert into student_parents(student_id,parent_id) values ('${st}','${par}');
      insert into academic_sessions(id,name,start_date,end_date) values ('session-test','Test Session','2026-01-01','2027-01-01');
      insert into fee_categories(id,name,code) values ('tuition','Tuition','TU');
      insert into student_fee_assignments(id,student_id,academic_session_id,fee_category_id,component_name,installment_label,base_amount,due_date) values ('fee','${st}','session-test','tuition','Tuition','Term 1',1000,'2027-01-01');
      insert into payment_submissions(id,student_id,parent_id,academic_session_id,amount,payment_date,transaction_id) values ('proof','${st}','${par}','session-test',300,'2026-12-01','TEST-UPI-1'),('over','${st}','${par}','session-test',9999,'2026-12-01','TEST-UPI-2');
      grant select,insert,update,delete on all tables in schema public to authenticated;
      revoke update on public.notifications from authenticated;
      grant update(is_read) on public.notifications to authenticated;
    `);
    const queryRPC=async(action,id,input={})=>(await db.query('select public.ris_manual_payment_atomic($1,$2,$3::jsonb) as result',[action,id,JSON.stringify(input)])).rows[0].result;
    const identity=async(id)=>{
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
      await db.exec('set role authenticated');
    };
    await identity(parentA);
    await assert.rejects(queryRPC('approve_upi','proof'),/Unauthorized finance operator/);
    await identity(accountant);
    const result=await queryRPC('approve_upi','proof');
    assert.equal(Number(result.receipt.total_paid),300);
    const repeat=await queryRPC('approve_upi','proof');
    assert.equal(repeat.receipt.receipt_number,result.receipt.receipt_number);
    await assert.rejects(queryRPC('approve_upi','over'),/cannot be fully allocated/);
    await db.exec('reset role');
    assert.equal(Number((await db.query("select amount_paid from student_fee_assignments where id='fee'")).rows[0].amount_paid),300);
    assert.equal((await db.query("select status from payment_submissions where id='over'")).rows[0].status,'Pending Verification');
    assert.equal(Number((await db.query('select count(*) from payment_transactions')).rows[0].count),1);
    await identity(accountant);
    const cash=await queryRPC('record_offline','cash',{student_id:st,academic_session_id:'session-test',amount:100,payment_method:'Cash',payment_date:'2026-12-01'});
    assert.equal(Number(cash.receipt.total_paid),100);
    const cheque=await queryRPC('record_offline','cheque',{student_id:st,academic_session_id:'session-test',amount:200,payment_method:'Cheque',cheque_number:'1234',payment_date:'2026-12-01'});
    assert.equal(cheque.receipt,null);
    const cleared=await queryRPC('clear_cheque','cheque');
    assert.equal(Number(cleared.receipt.total_paid),200);
    await db.exec('reset role');
    assert.equal(Number((await db.query("select amount_paid from student_fee_assignments where id='fee'")).rows[0].amount_paid),600);
    await identity(parentA);
    assert.equal(Number((await db.query('select count(*) from student_parents')).rows[0].count),1);
    assert.equal(Number((await db.query('select count(*) from students')).rows[0].count),1);
    assert.equal(Number((await db.query('select count(*) from notifications')).rows[0].count),3);
    await assert.rejects(db.exec("update notifications set body='tampered'"),/permission denied/);
    await identity(parentB);
    assert.equal(Number((await db.query('select count(*) from notifications')).rows[0].count),0);
    assert.equal(Number((await db.query('select count(*) from student_parents')).rows[0].count),0);
    assert.equal(Number((await db.query('select count(*) from students')).rows[0].count),0);
    await identity(accountant);
    assert.equal(Number((await db.query('select count(*) from students')).rows[0].count),1);
  } finally { await db.close(); }
});
