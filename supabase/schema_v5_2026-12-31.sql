-- =============================================================================
-- Kabinet Loka Eksplora 2027 (HIMAKOM FMIPA ULM)
-- Supabase / PostgreSQL Additive Migration Schema v5 (2026-12-31)
-- Catatan Arsitektur: Migrasi aditif idempoten di atas schema_v4_2026-12-30.sql
--   tanpa menimpa atau mengubah schema_v1_* sampai schema_v4_*.
-- Label Perubahan: v5 (Least-privilege grants untuk role anon agar mode
--   supabase_public dapat membaca data publik aman via RLS/views, menerima
--   aspirasi baru via INSERT RLS, dan mengecek status tiket via RPC
--   get_aspiration_status tanpa mengekspos PII atau membuka akses admin)
-- =============================================================================

-- 1. Cabut hak berlebih (truncate, references, trigger, write) dari anon
revoke all on public.profiles from anon;
revoke all on public.org_positions from anon;
revoke all on public.programs from anon;
revoke all on public.attendance_sessions from anon;
revoke all on public.attendance_sessions_public from anon;
revoke all on public.attendance_records from anon;
revoke all on public.meeting_minutes from anon;
revoke all on public.audit_logs from anon;
revoke all on public.admin_revoked_tokens from public, anon, authenticated;

revoke all on public.org_units from anon;
revoke all on public.org_positions_public from anon;
revoke all on public.programs_public from anon;
revoke all on public.calendar_events from anon;
revoke all on public.official_documents from anon;
revoke all on public.finance_public_summaries from anon;
revoke all on public.data_sync_sources from anon;
revoke all on public.inventory_items from anon;
revoke all on public.aspirations from anon;

-- 2. Berikan hak least-privilege eksplisit untuk anon (seluruhnya tetap dikawal RLS / public views)
grant select on public.org_units to anon;
grant select on public.org_positions_public to anon;
grant select on public.programs_public to anon;
grant select on public.calendar_events to anon;
grant select on public.official_documents to anon;
grant select on public.finance_public_summaries to anon;
grant select on public.data_sync_sources to anon;
grant select on public.inventory_items to anon;

-- Publik hanya boleh INSERT aspirasi baru (dikawal policy public_insert_aspiration),
-- TIDAK boleh SELECT/UPDATE/DELETE tabel aspirations secara langsung.
grant insert on public.aspirations to anon;

-- Pelacakan status tiket publik hanya lewat fungsi RPC aman tanpa PII
grant execute on function public.get_aspiration_status(text) to anon, authenticated;

-- 3. Indeks unik komposit idempoten untuk org_positions agar seed jabatan tidak pernah duplikat
create unique index if not exists uq_org_positions_unit_title_sub
  on public.org_positions (unit_code, title, coalesce(sub_division, ''));
