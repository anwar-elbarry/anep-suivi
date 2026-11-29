-- Droits d'accès de l'application aux tables.
--
-- Supabase n'ouvre plus automatiquement les nouvelles tables du schéma « public » à l'API (projets créés depuis le
-- 30 mai 2026, tous les projets depuis le 30 octobre 2026) : sans GRANT explicite, toute lecture ou écriture renvoie
-- « permission denied for table … ». Ce script donne à l'utilisateur connecté (rôle « authenticated ») l'accès aux
-- tables de l'application ; la sécurité par ligne (RLS) continue de limiter chacun à ses propres données.
-- Aucun droit n'est donné au rôle « anon » : l'application exige une connexion.
--
-- Sans effet si les droits existent déjà ; à relancer après toute migration qui crée une table.
do $$
declare t text;
begin
  foreach t in array array[
    'marches', 'intervenants', 'ordres_service', 'pv_reunions', 'bpde_lignes', 'attachements', 'attachement_lignes',
    'documents', 'decomptes', 'activites', 'garanties', 'avenants', 'reserves', 'modeles', 'pieces_jointes', 'planning_taches'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    elsif t <> 'planning_taches' then -- créée par une migration ultérieure, qui accorde elle-même ses droits
      raise notice 'Table public.% absente : appliquez d''abord les migrations précédentes, puis relancez ce script.', t;
    end if;
  end loop;
end $$;
