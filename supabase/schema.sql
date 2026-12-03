-- ============================================================
-- Panel de Trabajos — esquema de base de datos (Supabase)
-- ============================================================
create extension if not exists pgcrypto;

-- ---------- Perfiles (admin / vendedor) ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'vendedor' check (role in ('admin','vendedor')),
  name text not null default '',
  email text not null default '',
  active boolean not null default true,
  guest_token text not null unique default encode(gen_random_bytes(12),'hex'),
  ingest_token text not null unique default encode(gen_random_bytes(24),'hex'),
  created_at timestamptz not null default now()
);

-- El primer usuario que se crea es admin; los siguientes, vendedores.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, role, name, email)
  values (
    new.id,
    case when exists (select 1 from public.profiles) then 'vendedor' else 'admin' end,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)),
    new.email
  );
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active);
$$;
create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

-- ---------- Clientes ----------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  email text default '',
  instagram text default '',
  plan_name text default '',
  plan_posts int not null default 15 check (plan_posts between 1 and 500),
  start_date date,
  pay_date date,
  guest_token text not null unique default encode(gen_random_bytes(12),'hex'),
  created_at timestamptz not null default now()
);
create index on public.clients(seller_id);

-- ---------- Trabajos ----------
create table public.works (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  reel_url text not null,
  before_url text default '',
  after_url text default '',
  date date not null default current_date,
  note text default '',
  created_at timestamptz not null default now()
);
create index on public.works(client_id);
create index on public.works(seller_id);

-- No permitir más trabajos que los posts del plan
create or replace function public.check_plan_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare used int; total int;
begin
  select plan_posts into total from public.clients where id = new.client_id;
  select count(*) into used from public.works where client_id = new.client_id;
  if used >= total then raise exception 'PLAN_FULL'; end if;
  return new;
end $$;
create trigger works_plan_limit before insert on public.works
  for each row execute function public.check_plan_limit();

-- ---------- Remitentes destacados ----------
create table public.mail_rules (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  match text not null,
  created_at timestamptz not null default now()
);
create index on public.mail_rules(seller_id);

-- ---------- Mails recibidos (los carga el script de Gmail) ----------
create table public.mails (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  gmail_id text not null,
  from_email text not null default '',
  from_name text default '',
  subject text default '',
  snippet text default '',
  received_at timestamptz not null default now(),
  seen boolean not null default false,
  alerted boolean not null default false,
  unique (seller_id, gmail_id)
);
create index on public.mails(seller_id, received_at desc);

-- ---------- Alertas de perfil no disponible ----------
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  mail_id uuid references public.mails(id) on delete set null,
  handle text,
  reason text not null default 'manual' check (reason in ('missing','full','manual')),
  note text default '',
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.alerts(seller_id);
create index on public.alerts(mail_id);

-- ============================================================
-- Seguridad (RLS): admin ve todo; vendedor solo lo suyo
-- ============================================================
alter table public.profiles   enable row level security;
alter table public.clients    enable row level security;
alter table public.works      enable row level security;
alter table public.mail_rules enable row level security;
alter table public.mails      enable row level security;
alter table public.alerts     enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy clients_all on public.clients for all to authenticated
  using ((seller_id = auth.uid() and public.is_active_user()) or public.is_admin())
  with check ((seller_id = auth.uid() and public.is_active_user()) or public.is_admin());

create policy works_all on public.works for all to authenticated
  using ((seller_id = auth.uid() and public.is_active_user()) or public.is_admin())
  with check (
    exists (select 1 from public.clients c where c.id = client_id and c.seller_id = works.seller_id)
    and ((seller_id = auth.uid() and public.is_active_user()) or public.is_admin())
  );

create policy rules_all on public.mail_rules for all to authenticated
  using ((seller_id = auth.uid() and public.is_active_user()) or public.is_admin())
  with check ((seller_id = auth.uid() and public.is_active_user()) or public.is_admin());

create policy mails_select on public.mails for select to authenticated
  using (seller_id = auth.uid() or public.is_admin());
create policy mails_update on public.mails for update to authenticated
  using (seller_id = auth.uid() and public.is_active_user())
  with check (seller_id = auth.uid());

create policy alerts_select on public.alerts for select to authenticated
  using (seller_id = auth.uid() or public.is_admin());
create policy alerts_insert on public.alerts for insert to authenticated
  with check (seller_id = auth.uid() and public.is_active_user());
create policy alerts_update on public.alerts for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ============================================================
-- Vista de invitado (sin login, solo lectura, por token)
-- ============================================================
create or replace function public.guest_view(p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
declare ids uuid[];
begin
  select array_agg(c.id order by c.created_at) into ids
  from public.clients c join public.profiles p on p.id = c.seller_id
  where p.active and (c.guest_token = p_token or p.guest_token = p_token);
  if ids is null then return null; end if;
  return json_build_object(
    'clients', (select coalesce(json_agg(json_build_object(
        'id', c.id, 'name', c.name, 'plan_name', c.plan_name, 'plan_posts', c.plan_posts,
        'start_date', c.start_date, 'pay_date', c.pay_date) order by c.created_at), '[]'::json)
      from public.clients c where c.id = any(ids)),
    'works', (select coalesce(json_agg(json_build_object(
        'id', w.id, 'client_id', w.client_id, 'reel_url', w.reel_url, 'before_url', w.before_url,
        'after_url', w.after_url, 'date', w.date, 'note', w.note) order by w.date), '[]'::json)
      from public.works w where w.client_id = any(ids))
  );
end $$;
revoke all on function public.guest_view(text) from public;
grant execute on function public.guest_view(text) to anon, authenticated;

-- ============================================================
-- Fotos (bucket público de lectura; cada vendedor escribe en su carpeta)
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('works', 'works', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy works_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'works' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy works_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'works' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy works_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'works' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Avisos en vivo de mails nuevos
alter publication supabase_realtime add table public.mails;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.check_plan_limit() from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_active_user() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_active_user() to authenticated;

-- ============================================================
-- Importe del plan, ciclo de pago e historial de pagos
-- ============================================================
alter table public.clients
  add column plan_amount numeric(12,2),
  add column currency text not null default 'USD' check (currency in ('USD','ARS','EUR','MXN','CLP','COP','UYU','PEN','BRL')),
  add column billing_days int not null default 30 check (billing_days between 1 and 366);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12,2),
  currency text not null default 'USD',
  paid_at date not null default current_date,
  due_date date,
  created_at timestamptz not null default now()
);
create index on public.payments(client_id);
create index on public.payments(seller_id);
alter table public.payments enable row level security;

create policy payments_all on public.payments for all to authenticated
  using ((seller_id = auth.uid() and public.is_active_user()) or public.is_admin())
  with check (
    exists (select 1 from public.clients c where c.id = client_id and c.seller_id = payments.seller_id)
    and ((seller_id = auth.uid() and public.is_active_user()) or public.is_admin())
  );

create or replace function public.mark_paid(p_client uuid, p_paid_at date, p_amount numeric, p_next date)
returns void language plpgsql security invoker set search_path = public as $$
declare c public.clients%rowtype;
begin
  select * into c from public.clients where id = p_client for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into public.payments (client_id, seller_id, amount, currency, paid_at, due_date)
  values (c.id, c.seller_id, coalesce(p_amount, c.plan_amount), c.currency, coalesce(p_paid_at, current_date), c.pay_date);
  update public.clients set pay_date = p_next where id = c.id;
end $$;
revoke all on function public.mark_paid(uuid, date, numeric, date) from public, anon;
grant execute on function public.mark_paid(uuid, date, numeric, date) to authenticated;
