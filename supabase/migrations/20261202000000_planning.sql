-- Planning des travaux : tâches planifiées d'un marché et paramètres du planning.

alter table public.marches
  add column if not exists planning_debut date,
  add column if not exists planning_fin date,
  -- Jours travaillés : 0 = dimanche … 6 = samedi (du lundi au samedi par défaut).
  add column if not exists planning_jours smallint[] not null default '{1,2,3,4,5,6}';

create table public.planning_taches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  marche_id uuid not null references public.marches (id) on delete cascade,
  ordre integer not null default 0,           -- numéro de la tâche dans le planning
  lot text not null default 'divers',         -- lot d'exécution (clé : installation, structure, peinture…)
  numero text not null default '',            -- n° de prix du bordereau
  designation text not null default '',
  date_debut date not null,
  date_fin date not null,
  duree_jours integer not null default 1,     -- en jours ouvrés
  avancement numeric(5, 2) not null default 0 check (avancement between 0 and 100),
  dependances integer[] not null default '{}', -- numéros d'ordre des tâches à engager avant
  bpde_ligne_id uuid references public.bpde_lignes (id) on delete set null,
  created_at timestamptz not null default now(),
  check (date_fin >= date_debut)
);
create index planning_taches_marche_idx on public.planning_taches (marche_id, ordre);

create trigger planning_taches_proprietaire before insert or update on public.planning_taches
  for each row execute function public.verifier_proprietaire_marche();

alter table public.planning_taches enable row level security;
create policy "planning_taches_select_proprietaire" on public.planning_taches for select to authenticated using (user_id = (select auth.uid()));
create policy "planning_taches_insert_proprietaire" on public.planning_taches for insert to authenticated with check (user_id = (select auth.uid()));
create policy "planning_taches_update_proprietaire" on public.planning_taches for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "planning_taches_delete_proprietaire" on public.planning_taches for delete to authenticated using (user_id = (select auth.uid()));

-- Accès de l'application : Supabase n'ouvre plus automatiquement les nouvelles tables à l'API.
grant select, insert, update, delete on public.planning_taches to authenticated;
