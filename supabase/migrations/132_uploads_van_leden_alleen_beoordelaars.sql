-- ============================================================================
-- 132_uploads_van_leden_alleen_beoordelaars.sql
--
-- Alles wat een lid zelf in zijn dossier zet is alleen zichtbaar voor de
-- beoordelaars van het project (en voor het lid zelf).
--
-- Aanleiding: een lid uploadde een financieel formulier zonder dat er een
-- verzoek aan hing. Zo'n upload krijgt categorie 'overig' en was daarmee
-- zichtbaar voor alle moderators en beheerders. Migratie 128 schermde alleen
-- af op categorie; wat een lid uploadt weten we vooraf niet, dus de categorie
-- is daar geen betrouwbaar kenmerk.
--
-- Nieuwe regel voor het team:
--   * categorie financieel of identiteit        -> alleen beoordelaars (was al zo)
--   * door het lid zelf geupload (uploaded_by = profile_id), elke categorie
--                                               -> alleen beoordelaars (nieuw)
--   * door het team in het dossier gezet        -> moderators en beheerders
-- Platformbeheerders hebben geen ingang tot de eerste twee.
--
-- Er verandert geen data: de regel volgt uit kolommen die er al zijn. De
-- bewaartermijn blijft alleen voor categorie financieel gelden.
--
-- Kan breken: een moderator die geen beoordelaar is ziet de reactie op een
-- gewoon uploadverzoek (bijv. categorie contract) niet meer; het verzoek zelf
-- en de status wel.
-- ============================================================================

create or replace function public.can_access_member_file_row(
  p_project_id uuid, p_category text, p_profile_id uuid, p_uploaded_by uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when is_sensitive_category(p_category) or p_uploaded_by is not distinct from p_profile_id
      then is_project_reviewer(p_project_id)
    else has_membership(p_project_id, 'moderator') or is_platform_admin()
  end;
$$;

drop policy if exists "member_files_staff_all" on public.member_files;
create policy "member_files_staff_all" on public.member_files for all
  using (can_access_member_file_row(project_id, category, profile_id, uploaded_by))
  with check (can_access_member_file_row(project_id, category, profile_id, uploaded_by));

-- Zelfde regel voor het bestand zelf in bucket member-files (signed URL's).
create or replace function public.can_access_member_file_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from member_files mf
    where mf.file_path = p_name
      and can_access_member_file_row(mf.project_id, mf.category, mf.profile_id, mf.uploaded_by)
  );
$$;
