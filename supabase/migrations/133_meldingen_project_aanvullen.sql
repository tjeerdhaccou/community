-- 133_meldingen_project_aanvullen.sql
-- De bel toont meldingen voortaan per project (filter op notifications.project_id).
-- De edge function dispatch-notification zette project_id niet, dus die meldingen
-- hingen aan geen enkel project. Hier vullen we ze aan via het gerelateerde item.
-- Meldingen waarvan het item inmiddels verwijderd is blijven leeg en zijn dan
-- nergens meer zichtbaar. Idempotent: raakt alleen rijen zonder project_id.

update notifications n set project_id = p.project_id
  from posts p
 where n.project_id is null and n.related_type = 'post' and p.id = n.related_id;

update notifications n set project_id = p.project_id
  from comments c join posts p on p.id = c.post_id
 where n.project_id is null and n.related_type = 'comment' and c.id = n.related_id;

update notifications n set project_id = u.project_id
  from updates u
 where n.project_id is null and n.related_type = 'update' and u.id = n.related_id;

update notifications n set project_id = m.project_id
  from meetings m
 where n.project_id is null and n.related_type = 'event' and m.id = n.related_id;

update notifications n set project_id = d.project_id
  from document_requests d
 where n.project_id is null and n.related_type = 'document_request' and d.id = n.related_id;

update notifications n set project_id = s.project_id
  from signature_requests s
 where n.project_id is null and n.related_type = 'signature_request' and s.id = n.related_id;
