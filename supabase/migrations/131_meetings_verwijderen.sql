-- ============================================================================
-- Events (tabel `meetings`) konden niet verwijderd worden.
--
-- `meetings` had policies voor INSERT, SELECT en UPDATE, maar geen voor DELETE.
-- Met RLS aan betekent dat: een DELETE geeft geen fout, maar raakt 0 rijen.
-- De app haalde het event dan lokaal uit de lijst, en bij de volgende fetch
-- (realtime of opnieuw laden) stond het er weer.
--
-- Wie een event mag aanmaken en bewerken, mag het ook verwijderen: moderators
-- en beheerders van het project (has_membership telt ook org-beheerders met
-- het project in hun scope mee) en platformbeheerders. Aanmeldingen, bestanden,
-- agendapunten, besluiten en actiepunten gaan mee via ON DELETE CASCADE.
-- Het demoproject blijft read-only: een anonieme bezoeker heeft geen membership.
-- ============================================================================

DROP POLICY IF EXISTS "Moderators can delete meetings" ON meetings;
CREATE POLICY "Moderators can delete meetings"
  ON meetings FOR DELETE
  USING (is_platform_admin() OR has_membership(project_id, 'moderator'));
