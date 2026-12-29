-- =============================================================================
-- Kabinet Loka Eksplora 2027 (HIMAKOM FMIPA ULM)
-- Supabase / PostgreSQL Full-Stack Schema v1 (2026-12-30)
-- Timezone standar aplikasi: Asia/Makassar (WITA, UTC+8)
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. ENUM TYPES
create type public.app_role as enum (
  'superadmin_bph',
  'icrc',
  'sekum',
  'bendum',
  'kadep',
  'staff'
);

create type public.publish_status as enum ('draft', 'pending_review', 'published', 'archived');
create type public.event_status as enum ('Rencana', 'Ditunda', 'Batal');
create type public.event_certainty as enum ('Pasti', 'Opsi Kemungkinan');
create type public.event_kind as enum ('Kegiatan Utama', 'Rutin / Sampingan');
create type public.aspiration_status as enum ('masuk', 'diproses', 'selesai', 'arsip');
create type public.doc_ratification as enum ('draft_internal', 'sah_forum');

-- 2. PROFILES & RBAC
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.app_role not null default 'staff',
  unit_code text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. ORGANISASI (Sumber 1: Organigram HIMAKOM - terpisah dari Kalender & Proker)
create table public.org_units (
  code text primary key, -- DPO, BPH, HR, PSDM, ORSE, SOSMA, KOMINFO, HARMONI, PADI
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
  holder_name_private text, -- HANYA internal, tidak keluar di view publik bila show_person_public=false
  show_person_public boolean not null default false,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

-- 4. PROGRAM KERJA (Sumber 2: Pendataan Program Kerja HIMAKOM)
create table public.programs (
  id text primary key,
  unit_code text not null references public.org_units(code),
  unit_label text not null,
  name text not null,
  schedule_status text not null check (schedule_status in ('Terjadwal', 'Opsi Tanggal', 'Sepanjang 2027', 'Belum Dijadwalkan')),
  date_summary text,
  description text not null,
  pic_internal text,
  budget_estimate_idr bigint, -- internal only
  publish_status public.publish_status not null default 'draft',
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. KALENDER 2027 (Sumber 3: Kalender HIMAKOM 2027)
create table public.calendar_events (
  id text primary key,
  start_date date not null,
  end_date date not null,
  title text not null,
  display_name text not null check (char_length(display_name) <= 40),
  category text not null,
  pic_public text,
  location text,
  time_range_wita text,
  registration_url text,
  status public.event_status not null default 'Rencana',
  certainty public.event_certainty not null default 'Pasti',
  event_kind public.event_kind not null default 'Kegiatan Utama',
  option_group text,
  custom_color text not null default 'Ikut Kategori',
  description text,
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_dates_valid check (end_date >= start_date)
);

-- 6. RUANG ASPIRASI (Masuk DB nyata, mendukung anonim & pelacakan tiket)
create table public.aspirations (
  id uuid primary key default gen_random_uuid(),
  ticket_code text not null unique,
  sender_name text, -- NULL bila anonim
  is_anonymous boolean not null default true,
  target_unit text not null,
  message text not null check (char_length(message) between 10 and 1000),
  status public.aspiration_status not null default 'masuk',
  internal_note text,
  handled_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. ARSIP DOKUMEN ATURAN (AD/ART, GBHO, SOP)
create table public.official_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  hierarchy_level text not null, -- AD/ART DPM-BEM, TAP DPM, PerGubMa, AD/ART HMPS, GBHO, SOP
  version_label text not null,
  ratification_status public.doc_ratification not null default 'draft_internal',
  ratified_at date,
  public_url text, -- hanya diisi untuk dokumen sah_forum
  summary text,
  created_at timestamptz not null default now()
);

-- 8. MODUL OPERASIONAL LANJUTAN (Siap Tahap 2-5)
create table public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  unit_code text,
  qr_secret text not null,
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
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
  total_income_idr bigint not null,
  total_expense_idr bigint not null,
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
  rental_fee_idr bigint not null default 0,
  is_rentable_public boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 9. AUDIT LOG (Append-only untuk akuntabilitas pengurus)
create table public.audit_logs (
  id bigserial primary key,
  actor_id uuid references public.profiles(id),
  actor_role text not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

-- 10. INDEXES
create index idx_calendar_dates on public.calendar_events (start_date, end_date);
create index idx_programs_unit_status on public.programs (unit_code, publish_status);
create index idx_aspirations_status_created on public.aspirations (status, created_at desc);
create index idx_audit_logs_created on public.audit_logs (created_at desc);

-- 11. ROW LEVEL SECURITY (RLS)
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

-- Public read policies (STRICTLY non-PII, published/approved only)
create policy "public_read_org_units" on public.org_units
  for select using (true);

create policy "public_read_programs_published" on public.programs
  for select using (publish_status = 'published');

create policy "public_read_calendar_active" on public.calendar_events
  for select using (is_public = true and status <> 'Batal');

create policy "public_read_ratified_docs" on public.official_documents
  for select using (ratification_status = 'sah_forum');

create policy "public_read_finance_summaries" on public.finance_public_summaries
  for select using (true);

-- Public insert policy for Aspirasi (insert only, cannot read others' aspirations)
create policy "public_insert_aspiration" on public.aspirations
  for insert with check (char_length(message) between 10 and 1000);

-- Authenticated staff/BPH policies (example for aspirations & audit_logs)
create policy "bph_icrc_read_aspirations" on public.aspirations
  for select using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_active = true
        and (p.role in ('superadmin_bph', 'icrc') or (p.role = 'kadep' and p.unit_code = aspirations.target_unit))
    )
  );

create policy "bph_read_audit_logs" on public.audit_logs
  for select using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_active = true
        and p.role in ('superadmin_bph', 'icrc')
    )
  );
