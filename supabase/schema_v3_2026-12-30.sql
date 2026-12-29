-- =============================================================================
-- Kabinet Loka Eksplora 2027 (HIMAKOM FMIPA ULM)
-- Supabase / PostgreSQL Full-Stack Schema v3 (2026-12-30)
-- Catatan Arsitektur: Skema ini adalah DDL lengkap mandiri (standalone greenfield)
--   untuk versi v3 tanpa menimpa atau mengubah schema_v1_* dan schema_v2_*.
-- Label Perubahan: v3 (Revokasi Token jti + fungsi prune_expired_revoked_tokens,
--   Ticket Lookup RPC, Sync 3 Sheets, Constraint internal_note <= 500 & format
--   tiket & option_group non-kosong, Conflict Checker RPC + HIMAKOM Day Rabu,
--   set search_path = public pada seluruh fungsi & trigger)
-- Timezone standar aplikasi: Asia/Makassar (WITA, UTC+8)
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. ENUM TYPES
do $$ begin
  create type public.app_role as enum (
    'superadmin_bph',
    'icrc',
    'sekum',
    'bendum',
    'kadep',
    'staff'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.publish_status as enum ('draft', 'pending_review', 'published', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.event_status as enum ('Rencana', 'Ditunda', 'Batal');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.event_certainty as enum ('Pasti', 'Opsi Kemungkinan');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.event_kind as enum ('Kegiatan Utama', 'Rutin / Sampingan');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.aspiration_status as enum ('masuk', 'diproses', 'selesai', 'arsip');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.doc_ratification as enum ('draft_internal', 'sah_forum');
exception when duplicate_object then null; end $$;

-- 2. TRIGGER FUNCTIONS (updated_at & append-only audit, search_path terkunci)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'audit_logs bersifat append-only dan tidak dapat diubah atau dihapus';
end;
$$;

-- 3. PROFILES & RBAC
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.app_role not null default 'staff',
  unit_code text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_profiles_unit_code check (
    unit_code is null or unit_code in ('DPO', 'BPH', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI')
  )
);

-- 4. ORGANISASI (Sumber 1: Organigram HIMAKOM - terpisah dari Kalender & Proker)
create table public.org_units (
  code text primary key check (code in ('DPO', 'BPH', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI')),
  name text not null,
  tier text not null check (tier in ('dpo', 'bph', 'departemen')),
  mandate text not null,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

create table public.org_positions (
  id uuid primary key default gen_random_uuid(),
  unit_code text not null references public.org_units(code) on delete cascade,
  title text not null,
  sub_division text,
  responsibilities text,
  holder_name_private text, -- HANYA internal, tidak diekspos oleh view publik
  show_person_public boolean not null default false,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

-- 5. PROGRAM KERJA (Sumber 2: Pendataan Program Kerja HIMAKOM)
create table public.programs (
  id text primary key,
  unit_code text not null references public.org_units(code),
  unit_label text not null,
  name text not null,
  schedule_status text not null check (schedule_status in ('Terjadwal', 'Opsi Tanggal', 'Sepanjang 2027', 'Belum Dijadwalkan')),
  date_summary text,
  description text not null,
  pic_internal text, -- HANYA internal, tidak masuk public.programs_public
  budget_estimate_idr bigint check (budget_estimate_idr is null or budget_estimate_idr >= 0), -- HANYA internal
  publish_status public.publish_status not null default 'draft',
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. KALENDER 2027 (Sumber 3: Kalender HIMAKOM 2027)
create table public.calendar_events (
  id text primary key,
  start_date date not null,
  end_date date not null,
  title text not null,
  display_name text not null check (char_length(display_name) <= 40),
  category text not null check (category in (
    'Rekrutmen',
    'Rapat dan Sidang',
    'Program Kerja',
    'Kaderisasi',
    'PEMIRA',
    'HIMAKOM Day dan Peringatan',
    'Akademik dan Akreditasi',
    'Sosial dan Pengabdian',
    'BEM dan DPM',
    'Keuangan dan Laporan',
    'Lainnya'
  )),
  pic_public text,
  location text,
  time_range_wita text,
  registration_url text,
  status public.event_status not null default 'Rencana',
  certainty public.event_certainty not null default 'Pasti',
  event_kind public.event_kind not null default 'Kegiatan Utama',
  option_group text,
  custom_color text not null default 'Ikut Kategori' check (custom_color in (
    'Ikut Kategori', 'Oranye', 'Ungu', 'Biru Navy', 'Biru Terang', 'Cokelat', 'Kuning', 'Merah', 'Hijau'
  )),
  description text,
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_dates_valid check (end_date >= start_date),
  constraint chk_dates_year_2027 check (start_date >= date '2027-01-01' and end_date <= date '2027-12-31'),
  constraint chk_calendar_option_group_nonempty check (option_group is null or length(trim(option_group)) > 0)
);

-- 7. RUANG ASPIRASI (Masuk DB nyata, mendukung anonim & pelacakan tiket aman)
create table public.aspirations (
  id uuid primary key default gen_random_uuid(),
  ticket_code text not null unique,
  sender_name text,
  is_anonymous boolean not null default true,
  target_unit text not null check (target_unit in ('BPH', 'DPO', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI', 'UMUM')),
  message text not null check (char_length(message) between 10 and 1000),
  status public.aspiration_status not null default 'masuk',
  internal_note text,
  handled_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_aspirations_anonymity check (is_anonymous = false or sender_name is null),
  constraint chk_aspirations_internal_note_len check (internal_note is null or char_length(internal_note) <= 500),
  constraint chk_aspirations_ticket_format check (ticket_code ~ '^ASP-27-[0-9A-F]{6}$')
);

-- 8. ARSIP DOKUMEN ATURAN (AD/ART, GBHO, SOP)
create table public.official_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  hierarchy_level text not null,
  version_label text not null,
  ratification_status public.doc_ratification not null default 'draft_internal',
  ratified_at date,
  public_url text,
  summary text,
  created_at timestamptz not null default now(),
  constraint chk_official_docs_sah_forum check (ratification_status = 'sah_forum' or public_url is null)
);

-- 9. MODUL OPERASIONAL LANJUTAN (Siap Tahap 2-5)
create table public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  unit_code text check (unit_code is null or unit_code in ('BPH', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI')),
  qr_secret text not null,
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint chk_attendance_window check (expires_at > starts_at)
);

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  member_profile_id uuid not null references public.profiles(id),
  checked_in_at timestamptz not null default now(),
  unique (session_id, member_profile_id)
);

create table public.meeting_minutes (
  id uuid primary key default gen_random_uuid(),
  meeting_date date not null,
  title text not null,
  unit_code text,
  summary text not null,
  decisions jsonb not null default '[]'::jsonb,
  action_items jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.finance_public_summaries (
  id uuid primary key default gen_random_uuid(),
  period_label text not null,
  opening_balance_idr bigint not null,
  total_income_idr bigint not null check (total_income_idr >= 0),
  total_expense_idr bigint not null check (total_expense_idr >= 0),
  closing_balance_idr bigint not null,
  notes text,
  published_by uuid references public.profiles(id),
  published_at timestamptz not null default now()
);

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  item_code text not null unique,
  name text not null,
  condition text not null default 'Baik',
  quantity_total int not null default 1 check (quantity_total >= 0),
  quantity_available int not null default 1 check (quantity_available >= 0),
  rental_fee_idr bigint not null default 0 check (rental_fee_idr >= 0),
  is_rentable_public boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint chk_inventory_availability check (quantity_available <= quantity_total)
);

-- 10. AUDIT LOG (Append-only untuk akuntabilitas pengurus)
create table public.audit_logs (
  id bigserial primary key,
  actor_id uuid references public.profiles(id),
  actor_role text not null,
  actor_label text,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

-- 11. SUMBER SINKRONISASI 3 SPREADSHEET TERPISAH & REVOKASI TOKEN ADMIN (v3)
create table public.data_sync_sources (
  source_key text primary key check (source_key in ('kalender_2027', 'organigram', 'pendataan_proker')),
  label text not null,
  sheet_id text not null,
  access_status text not null check (access_status in ('public_ok', 'pending_401_unauthorized', 'error')),
  http_status int,
  notes text,
  last_checked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.admin_revoked_tokens (
  jti text primary key,
  revoked_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- Seed metadata 3 spreadsheet terpisah (idempotent)
insert into public.data_sync_sources (source_key, label, sheet_id, access_status, http_status, notes)
values
  ('kalender_2027', 'Kalender HIMAKOM 2027', '1M0x-eWZWzLc1fiyfsQVz2tPiPi3q7M0admCrD_sVY7E', 'public_ok', 200, 'Terbaca publik via CSV export.'),
  ('organigram', 'Organigram HIMAKOM', '1_qfAhE3zbUNXIqi3OupS7NAqPa7tfeA7LGR029AQpG4', 'pending_401_unauthorized', 401, 'Masih privat (401 Unauthorized); sumber sementara dari arsip Drive resmi (jabatan_saja).'),
  ('pendataan_proker', 'Pendataan Program Kerja HIMAKOM', '1lBo3AOS3E1AR8tTb-bp3YR8RJ-goAqR27GHl9hXZgTE', 'pending_401_unauthorized', 401, 'Masih privat (401 Unauthorized); sumber sementara dari rekap Drive resmi (41 proker).')
on conflict (source_key) do nothing;

-- 12. SAFE PUBLIC / INTERNAL VIEWS & SECURITY HELPER FUNCTIONS
create or replace view public.org_positions_public
with (security_invoker = false) as
select
  id,
  unit_code,
  title,
  sub_division,
  responsibilities,
  case
    when show_person_public then holder_name_private
    else null
  end as public_holder_name,
  show_person_public,
  sort_order,
  updated_at
from public.org_positions;

create or replace view public.programs_public
with (security_invoker = false) as
select
  id,
  unit_code,
  unit_label,
  name,
  schedule_status,
  date_summary,
  description,
  publish_status,
  updated_at
from public.programs
where publish_status = 'published';

create or replace function public.is_active_role(allowed_roles public.app_role[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null then false
    else exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_active = true
        and p.role = any(allowed_roles)
    )
  end;
$$;

create or replace function public.is_active_role_in_unit(allowed_roles public.app_role[], target_unit_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null or target_unit_code is null then false
    else exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_active = true
        and p.role = any(allowed_roles)
        and p.unit_code = target_unit_code
    )
  end;
$$;

revoke all on function public.is_active_role(public.app_role[]) from public;
grant execute on function public.is_active_role(public.app_role[]) to anon, authenticated;

revoke all on function public.is_active_role_in_unit(public.app_role[], text) from public;
grant execute on function public.is_active_role_in_unit(public.app_role[], text) to anon, authenticated;

create or replace view public.attendance_sessions_public
with (security_invoker = false) as
select
  s.id,
  s.title,
  s.unit_code,
  s.starts_at,
  s.expires_at,
  s.created_by,
  s.created_at
from public.attendance_sessions s
where public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'bendum', 'kadep', 'staff']::public.app_role[]);

-- Safe public RPC for aspiration ticket tracking (zero PII, zero message, zero internal_note)
create or replace function public.get_aspiration_status(p_ticket_code text)
returns table (
  ticket_code text,
  target_unit text,
  status public.aspiration_status,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    a.ticket_code,
    a.target_unit,
    a.status,
    a.updated_at
  from public.aspirations a
  where p_ticket_code is not null
    and upper(trim(p_ticket_code)) ~ '^ASP-27-[0-9A-F]{6}$'
    and a.ticket_code = upper(trim(p_ticket_code))
  limit 1;
$$;

revoke all on function public.get_aspiration_status(text) from public;
grant execute on function public.get_aspiration_status(text) to anon, authenticated;

-- Calendar 2027 conflict checker RPC (supports p_exclude_id and 4 locked conflict rules)
create or replace function public.check_calendar_conflict(
  p_start_date date,
  p_end_date date,
  p_event_kind public.event_kind,
  p_certainty public.event_certainty,
  p_option_group text default null,
  p_status public.event_status default 'Rencana',
  p_exclude_id text default null
)
returns table (
  conflict_severity text,
  conflict_with_id text,
  conflict_with_name text,
  message text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_start_date is null or p_end_date is null then
    raise exception 'Tanggal mulai dan selesai wajib diisi.';
  end if;
  if p_start_date < date '2027-01-01' or p_end_date > date '2027-12-31' then
    raise exception 'Tanggal kegiatan harus berada dalam rentang tahun 2027.';
  end if;
  if p_end_date < p_start_date then
    raise exception 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.';
  end if;

  if p_status in ('Batal', 'Ditunda') then
    return;
  end if;

  return query
  with overlapping as (
    select
      e.id,
      e.display_name,
      e.event_kind,
      e.certainty,
      e.option_group
    from public.calendar_events e
    where e.is_public = true
      and e.status not in ('Batal', 'Ditunda')
      and (p_exclude_id is null or e.id <> p_exclude_id)
      and e.start_date <= p_end_date
      and e.end_date >= p_start_date
  )
  select
    case
      when p_event_kind = 'Rutin / Sampingan' and o.event_kind = 'Rutin / Sampingan' then null
      when p_event_kind <> o.event_kind then 'note'
      when p_certainty = 'Pasti' and o.certainty = 'Pasti' then 'hard'
      when p_certainty <> o.certainty then 'warning'
      when nullif(trim(lower(p_option_group)), '') is not null
        and nullif(trim(lower(o.option_group)), '') is not null
        and nullif(trim(lower(p_option_group)), '') = nullif(trim(lower(o.option_group)), '') then null
      else 'info'
    end as conflict_severity,
    o.id as conflict_with_id,
    o.display_name as conflict_with_name,
    case
      when p_event_kind <> o.event_kind and o.event_kind = 'Rutin / Sampingan'
        then 'Bersamaan kegiatan rutin: ' || o.display_name
      when p_event_kind <> o.event_kind
        then 'Bersamaan kegiatan utama: ' || o.display_name
      when p_certainty = 'Pasti' and o.certainty = 'Pasti'
        then 'Bentrok keras dengan ' || o.display_name
      when p_certainty <> o.certainty
        then 'Bersamaan jadwal pasti/opsi: ' || o.display_name
      else 'Opsi tanggal beririsan dengan opsi lain: ' || o.display_name
    end as message
  from overlapping o
  where not (p_event_kind = 'Rutin / Sampingan' and o.event_kind = 'Rutin / Sampingan')
    and not (
      p_event_kind = 'Kegiatan Utama'
      and o.event_kind = 'Kegiatan Utama'
      and p_certainty = 'Opsi Kemungkinan'
      and o.certainty = 'Opsi Kemungkinan'
      and nullif(trim(lower(p_option_group)), '') is not null
      and nullif(trim(lower(o.option_group)), '') is not null
      and nullif(trim(lower(p_option_group)), '') = nullif(trim(lower(o.option_group)), '')
    )

  union all

  select
    'note'::text as conflict_severity,
    'himakom-day-rabu'::text as conflict_with_id,
    'HIMAKOM Day (Rutinan Rabu)'::text as conflict_with_name,
    'Bersamaan kegiatan rutin mingguan: HIMAKOM Day (Rutinan Rabu)'::text as message
  where p_event_kind = 'Kegiatan Utama'
    and exists (
      select 1
      from generate_series(p_start_date, p_end_date, interval '1 day') as d
      where extract(isodow from d) = 3
    )
    and not exists (
      select 1
      from public.calendar_events e
      where e.is_public = true
        and e.status not in ('Batal', 'Ditunda')
        and (p_exclude_id is null or e.id <> p_exclude_id)
        and e.start_date <= p_end_date
        and e.end_date >= p_start_date
        and e.event_kind = 'Rutin / Sampingan'
        and e.display_name ilike '%HIMAKOM Day%'
    );
end;
$$;

revoke all on function public.check_calendar_conflict(date, date, public.event_kind, public.event_certainty, text, public.event_status, text) from public;
grant execute on function public.check_calendar_conflict(date, date, public.event_kind, public.event_certainty, text, public.event_status, text) to authenticated;

-- Service-role only cleanup helper for expired revoked tokens
create or replace function public.prune_expired_revoked_tokens()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted int := 0;
begin
  delete from public.admin_revoked_tokens
  where expires_at <= now();
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.prune_expired_revoked_tokens() from public, anon, authenticated;

-- 13. UPDATED_AT & IMMUTABILITY TRIGGERS
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger trg_org_units_updated_at
  before update on public.org_units
  for each row execute function public.set_updated_at();

create trigger trg_org_positions_updated_at
  before update on public.org_positions
  for each row execute function public.set_updated_at();

create trigger trg_programs_updated_at
  before update on public.programs
  for each row execute function public.set_updated_at();

create trigger trg_calendar_events_updated_at
  before update on public.calendar_events
  for each row execute function public.set_updated_at();

create trigger trg_aspirations_updated_at
  before update on public.aspirations
  for each row execute function public.set_updated_at();

create trigger trg_inventory_items_updated_at
  before update on public.inventory_items
  for each row execute function public.set_updated_at();

create trigger trg_data_sync_sources_updated_at
  before update on public.data_sync_sources
  for each row execute function public.set_updated_at();

create trigger trg_audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function public.prevent_audit_log_mutation();

-- 14. INDEXES
create index idx_calendar_dates on public.calendar_events (start_date, end_date);
create index idx_programs_unit_status on public.programs (unit_code, publish_status);
create index idx_aspirations_status_created on public.aspirations (status, created_at desc);
create index idx_aspirations_target_unit on public.aspirations (target_unit, created_at desc);
create index idx_audit_logs_created on public.audit_logs (created_at desc);
create index idx_admin_revoked_tokens_exp on public.admin_revoked_tokens (expires_at);

-- 15. ROW LEVEL SECURITY (RLS) ON ALL 15 TABLES
alter table public.profiles enable row level security;
alter table public.org_units enable row level security;
alter table public.org_positions enable row level security;
alter table public.programs enable row level security;
alter table public.calendar_events enable row level security;
alter table public.aspirations enable row level security;
alter table public.official_documents enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;
alter table public.meeting_minutes enable row level security;
alter table public.finance_public_summaries enable row level security;
alter table public.inventory_items enable row level security;
alter table public.audit_logs enable row level security;
alter table public.data_sync_sources enable row level security;
alter table public.admin_revoked_tokens enable row level security;

-- Revoke direct anon/authenticated access where restricted
revoke all on public.profiles from anon;
revoke all on public.org_positions from anon;
revoke all on public.programs from anon;
revoke all on public.attendance_sessions from anon;
revoke all on public.attendance_records from anon;
revoke all on public.meeting_minutes from anon;
revoke all on public.audit_logs from anon;
revoke all on public.admin_revoked_tokens from public, anon, authenticated;

grant select on public.org_positions_public to anon, authenticated;
grant select on public.programs_public to anon, authenticated;
grant select on public.attendance_sessions_public to authenticated;
grant select on public.data_sync_sources to anon, authenticated;

-- (a) profiles
create policy "profiles_select_self_or_bph" on public.profiles
  for select using (
    id = auth.uid()
    or public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  );

create policy "profiles_manage_superadmin" on public.profiles
  for all using (
    public.is_active_role(array['superadmin_bph']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph']::public.app_role[])
  );

-- (b) org_units
create policy "public_read_org_units" on public.org_units
  for select using (true);

create policy "bph_icrc_manage_org_units" on public.org_units
  for all using (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  );

-- (c) org_positions (publik wajib lewat view public.org_positions_public)
create policy "internal_read_org_positions" on public.org_positions
  for select using (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum']::public.app_role[])
  );

create policy "bph_icrc_manage_org_positions" on public.org_positions
  for all using (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  );

-- (d) programs (publik wajib lewat view public.programs_public agar pic_internal & budget tidak bocor)
create policy "internal_read_programs" on public.programs
  for select using (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'bendum', 'kadep', 'staff']::public.app_role[])
  );

create policy "bph_icrc_sekum_manage_programs" on public.programs
  for all using (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum']::public.app_role[])
  );

create policy "kadep_draft_own_programs" on public.programs
  for insert with check (
    publish_status in ('draft', 'pending_review')
    and public.is_active_role_in_unit(array['kadep']::public.app_role[], programs.unit_code)
  );

create policy "kadep_update_own_draft_programs" on public.programs
  for update using (
    publish_status in ('draft', 'pending_review')
    and public.is_active_role_in_unit(array['kadep']::public.app_role[], programs.unit_code)
  ) with check (
    publish_status in ('draft', 'pending_review')
    and public.is_active_role_in_unit(array['kadep']::public.app_role[], programs.unit_code)
  );

-- (e) calendar_events
create policy "public_read_calendar_active" on public.calendar_events
  for select using (
    (is_public = true and status <> 'Batal')
    or public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'bendum', 'kadep', 'staff']::public.app_role[])
  );

create policy "bph_icrc_manage_calendar" on public.calendar_events
  for all using (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  );

-- (f) aspirations
create policy "public_insert_aspiration" on public.aspirations
  for insert with check (
    char_length(message) between 10 and 1000
    and status = 'masuk'
    and internal_note is null
    and handled_by is null
    and (not is_anonymous or sender_name is null)
    and ticket_code ~ '^ASP-27-[0-9A-F]{6}$'
    and target_unit in ('BPH', 'DPO', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI', 'UMUM')
  );

create policy "pengurus_read_aspirations" on public.aspirations
  for select using (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'bendum']::public.app_role[])
    or public.is_active_role_in_unit(array['kadep']::public.app_role[], aspirations.target_unit)
  );

create policy "bph_icrc_update_aspirations" on public.aspirations
  for update using (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
    and (internal_note is null or char_length(internal_note) <= 500)
  );

-- (g) official_documents
create policy "public_read_ratified_docs" on public.official_documents
  for select using (
    ratification_status = 'sah_forum'
    or public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'bendum', 'kadep', 'staff']::public.app_role[])
  );

create policy "bph_sekum_manage_docs" on public.official_documents
  for all using (
    public.is_active_role(array['superadmin_bph', 'sekum']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph', 'sekum']::public.app_role[])
  );

-- (h) attendance_sessions (qr_secret terlindungi dari staff non-pembuat)
create policy "creator_or_inti_read_attendance_sessions" on public.attendance_sessions
  for select using (
    created_by = auth.uid()
    or public.is_active_role(array['superadmin_bph', 'icrc', 'sekum']::public.app_role[])
  );

create policy "pengurus_manage_attendance_sessions" on public.attendance_sessions
  for all using (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum']::public.app_role[])
    or (created_by = auth.uid() and public.is_active_role(array['kadep']::public.app_role[]))
  ) with check (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum']::public.app_role[])
    or (created_by = auth.uid() and public.is_active_role(array['kadep']::public.app_role[]))
  );

-- (i) attendance_records
create policy "member_or_inti_read_attendance_records" on public.attendance_records
  for select using (
    member_profile_id = auth.uid()
    or public.is_active_role(array['superadmin_bph', 'icrc', 'sekum']::public.app_role[])
  );

create policy "member_insert_own_attendance" on public.attendance_records
  for insert with check (
    member_profile_id = auth.uid()
    and public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'bendum', 'kadep', 'staff']::public.app_role[])
  );

-- (j) meeting_minutes
create policy "pengurus_read_meeting_minutes" on public.meeting_minutes
  for select using (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'bendum', 'kadep', 'staff']::public.app_role[])
  );

create policy "pengurus_write_meeting_minutes" on public.meeting_minutes
  for all using (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'kadep']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'kadep']::public.app_role[])
  );

-- (k) finance_public_summaries
create policy "public_read_finance_summaries" on public.finance_public_summaries
  for select using (true);

create policy "bph_bendum_manage_finance" on public.finance_public_summaries
  for all using (
    public.is_active_role(array['superadmin_bph', 'bendum']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph', 'bendum']::public.app_role[])
  );

-- (l) inventory_items
create policy "public_or_pengurus_read_inventory" on public.inventory_items
  for select using (
    is_rentable_public = true
    or public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'bendum', 'kadep', 'staff']::public.app_role[])
  );

create policy "pengurus_manage_inventory" on public.inventory_items
  for all using (
    public.is_active_role(array['superadmin_bph', 'sekum', 'bendum']::public.app_role[])
    or public.is_active_role_in_unit(array['kadep']::public.app_role[], 'HR')
  ) with check (
    public.is_active_role(array['superadmin_bph', 'sekum', 'bendum']::public.app_role[])
    or public.is_active_role_in_unit(array['kadep']::public.app_role[], 'HR')
  );

-- (m) audit_logs (append-only, mutasi diblokir trigger)
create policy "bph_read_audit_logs" on public.audit_logs
  for select using (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  );

create policy "pengurus_insert_audit_logs" on public.audit_logs
  for insert with check (
    actor_id = auth.uid()
    and public.is_active_role(array['superadmin_bph', 'icrc', 'sekum', 'bendum', 'kadep', 'staff']::public.app_role[])
  );

-- (n) data_sync_sources (status sinkronisasi 3 spreadsheet terpisah)
create policy "public_read_data_sync_sources" on public.data_sync_sources
  for select using (true);

create policy "bph_icrc_manage_data_sync_sources" on public.data_sync_sources
  for all using (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  ) with check (
    public.is_active_role(array['superadmin_bph', 'icrc']::public.app_role[])
  );
