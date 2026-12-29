-- =============================================================================
-- Kabinet Loka Eksplora 2027 (HIMAKOM FMIPA ULM)
-- Supabase / PostgreSQL Full-Stack Schema v2 (2026-12-30)
-- Timezone standar aplikasi: Asia/Makassar (WITA, UTC+8)
-- Perbaikan keamanan & paritas v2:
--   - Public views (programs_public, org_positions_public, attendance_sessions_public)
--   - Nol akses anon langsung ke tabel privat (programs, org_positions, profiles)
--   - RLS eksplisit pada seluruh 13 tabel + UPDATE policy aspirations
--   - audit_logs.actor_label + INSERT policy + trigger immutability (append-only)
--   - Trigger updated_at otomatis pada seluruh 7 tabel mutable
--   - Domain CHECK constraints (2027, unit valid, anonimitas, sah_forum, inventaris)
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

-- 2. TRIGGER FUNCTIONS (updated_at & append-only audit)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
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
  constraint chk_dates_year_2027 check (start_date >= date '2027-01-01' and end_date <= date '2027-12-31')
);

-- 7. RUANG ASPIRASI (Masuk DB nyata, mendukung anonim & pelacakan tiket)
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
  constraint chk_aspirations_anonymity check (is_anonymous = false or sender_name is null)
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

-- 11. SAFE PUBLIC / INTERNAL VIEWS (Menyembunyikan kolom privat)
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

-- 12. UPDATED_AT & IMMUTABILITY TRIGGERS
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

create trigger trg_audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function public.prevent_audit_log_mutation();

-- 13. INDEXES
create index idx_calendar_dates on public.calendar_events (start_date, end_date);
create index idx_programs_unit_status on public.programs (unit_code, publish_status);
create index idx_aspirations_status_created on public.aspirations (status, created_at desc);
create index idx_aspirations_target_unit on public.aspirations (target_unit, created_at desc);
create index idx_audit_logs_created on public.audit_logs (created_at desc);

-- 14. ROW LEVEL SECURITY (RLS) ON ALL 13 TABLES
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

-- Revoke direct anon read on base tables that have private columns
revoke all on public.profiles from anon;
revoke all on public.org_positions from anon;
revoke all on public.programs from anon;
revoke all on public.attendance_sessions from anon;
revoke all on public.attendance_records from anon;
revoke all on public.meeting_minutes from anon;
revoke all on public.audit_logs from anon;

grant select on public.org_positions_public to anon, authenticated;
grant select on public.programs_public to anon, authenticated;
grant select on public.attendance_sessions_public to authenticated;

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
