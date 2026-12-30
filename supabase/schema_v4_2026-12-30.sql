-- =============================================================================
-- Kabinet Loka Eksplora 2027 (HIMAKOM FMIPA ULM)
-- Supabase / PostgreSQL Additive Migration Schema v4 (2026-12-30)
-- Catatan Arsitektur: Migrasi aditif idempoten di atas schema_v3_2026-12-30.sql
--   tanpa menimpa atau mengubah schema_v1_*, schema_v2_*, maupun schema_v3_*.
-- Label Perubahan: v4 (Kolom public_mirror_* pada data_sync_sources untuk
--   mencatat cermin publik .xlsx secara jujur terpisah dari sheet privat lama)
-- =============================================================================

alter table public.data_sync_sources
  add column if not exists public_mirror_id text,
  add column if not exists public_mirror_format text,
  add column if not exists public_mirror_status text,
  add column if not exists public_mirror_http_status int,
  add column if not exists public_mirror_notes text;

do $$ begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'chk_data_sync_mirror_format'
      and conrelid = 'public.data_sync_sources'::regclass
  ) then
    alter table public.data_sync_sources
      add constraint chk_data_sync_mirror_format
      check (public_mirror_format is null or public_mirror_format in ('csv', 'xlsx', 'json'));
  end if;
end $$;

-- Upsert metadata 3 spreadsheet terpisah sesuai verifikasi v4 (idempoten)
insert into public.data_sync_sources (
  source_key,
  label,
  sheet_id,
  access_status,
  http_status,
  notes,
  public_mirror_id,
  public_mirror_format,
  public_mirror_status,
  public_mirror_http_status,
  public_mirror_notes
)
values
  (
    'kalender_2027',
    'Kalender HIMAKOM 2027',
    '1M0x-eWZWzLc1fiyfsQVz2tPiPi3q7M0admCrD_sVY7E',
    'public_ok',
    200,
    'Terbaca publik (CSV 200 OK), 13 agenda cocok 100% dengan data lokal dan Supabase.',
    null,
    null,
    null,
    null,
    null
  ),
  (
    'organigram',
    'Organigram HIMAKOM',
    '1_qfAhE3zbUNXIqi3OupS7NAqPa7tfeA7LGR029AQpG4',
    'pending_401_unauthorized',
    401,
    'Sheet privat lama masih 401 Unauthorized. File .xlsx publik (200 OK) berisi template 2026 kosong (placeholder nama, tanpa DPO, departemen contoh), sehingga struktur 2027 jabatan_saja tidak ditimpa.',
    '1IUpL8LNb6GH2TpMBUhS3Iy_x7zhME770',
    'xlsx',
    'template_2026_empty',
    200,
    'Template 2026 kosong di .xlsx publik (placeholder nama, tanpa DPO, departemen contoh); tidak menimpa struktur 2027.'
  ),
  (
    'pendataan_proker',
    'Pendataan Program Kerja HIMAKOM',
    '1lBo3AOS3E1AR8tTb-bp3YR8RJ-goAqR27GHl9hXZgTE',
    'pending_401_unauthorized',
    401,
    'Sheet privat lama masih 401 Unauthorized. File .xlsx publik (200 OK) baru memuat 23 proker (SOSMA dan KOMINFO masih 0, ada typo insdental), sehingga tidak mengarang 49 proker dan data 41 proker 2027 tetap dipertahankan.',
    '1L7cdJcngTkp5eFtFbIOFWpagc9-_qv4w',
    'xlsx',
    'partial_23_programs',
    200,
    'Rekap .xlsx publik baru memuat 23 proker (SOSMA dan KOMINFO masih 0, ada typo insdental); 41 proker 2027 tetap dipertahankan.'
  )
on conflict (source_key) do update set
  label = excluded.label,
  sheet_id = excluded.sheet_id,
  access_status = excluded.access_status,
  http_status = excluded.http_status,
  notes = excluded.notes,
  public_mirror_id = excluded.public_mirror_id,
  public_mirror_format = excluded.public_mirror_format,
  public_mirror_status = excluded.public_mirror_status,
  public_mirror_http_status = excluded.public_mirror_http_status,
  public_mirror_notes = excluded.public_mirror_notes,
  last_checked_at = now();
