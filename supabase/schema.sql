create table if not exists public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    login_id text not null unique check (login_id ~ '^[A-Za-z0-9_-]{3,20}$'),
    student_id text unique check (student_id is null or student_id ~ '^[A-Za-z0-9_-]{3,20}$'),
    account_type text not null default 'student'
        check (account_type in ('student', 'staff')),
    full_name text not null check (char_length(trim(full_name)) >= 2),
    role text not null default 'student'
        check (role in ('admin', 'staff', 'student')),
    status text not null default 'pending'
        check (status in ('pending', 'approved')),
    created_at timestamptz not null default now()
);

alter table public.profiles
    add column if not exists login_id text;
update public.profiles
set login_id = student_id
where login_id is null;
alter table public.profiles
    alter column login_id set not null;
create unique index if not exists profiles_login_id_key
    on public.profiles (login_id);

alter table public.profiles
    alter column student_id drop not null;
alter table public.profiles
    add column if not exists account_type text not null default 'student'
    check (account_type in ('student', 'staff'));

alter table public.profiles
    add column if not exists status text not null default 'approved'
    check (status in ('pending', 'approved'));
alter table public.profiles
    alter column status set default 'pending';

alter table public.profiles enable row level security;

create or replace function public.is_election_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.profiles
        where id = (select auth.uid())
          and role in ('admin', 'staff')
    );
$$;

revoke all on function public.is_election_staff() from public;
grant execute on function public.is_election_staff() to authenticated;

create or replace function public.is_election_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.profiles
        where id = (select auth.uid())
          and role = 'admin'
    );
$$;

revoke all on function public.is_election_admin() from public;
grant execute on function public.is_election_admin() to authenticated;

drop policy if exists "Users can read their own profile or admins can read all"
    on public.profiles;
drop policy if exists "Users can read their own profile or election staff can read all"
    on public.profiles;
create policy "Users can read their own profile or election staff can read all"
    on public.profiles
    for select
    to authenticated
    using ((select auth.uid()) = id or (select public.is_election_staff()));

drop policy if exists "Admins can approve student profiles" on public.profiles;
create policy "Admins can approve student profiles"
    on public.profiles
    for update
    to authenticated
    using ((select public.is_election_admin()))
    with check ((select public.is_election_admin()));

revoke update on public.profiles from anon, authenticated;
grant update (status) on public.profiles to authenticated;

create or replace function public.create_election_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    requested_login_id text := new.raw_user_meta_data ->> 'login_id';
    requested_student_id text := new.raw_user_meta_data ->> 'student_id';
    requested_full_name text := new.raw_user_meta_data ->> 'full_name';
begin
    if requested_login_id is null then
        return new;
    end if;

    if coalesce(requested_login_id, '') !~ '^[A-Za-z0-9_-]{3,20}$'
       or lower(requested_login_id) in ('admin', 'staff')
       or coalesce(requested_student_id, '') !~ '^[A-Za-z0-9_-]{3,20}$'
       or char_length(trim(coalesce(requested_full_name, ''))) < 2 then
        raise exception 'Invalid account profile details';
    end if;

    insert into public.profiles (id, login_id, student_id, account_type, full_name, role, status)
    values (
        new.id,
        lower(requested_login_id),
        lower(requested_student_id),
        'student',
        trim(requested_full_name),
        'student',
        'pending'
    );
    return new;
end;
$$;

drop trigger if exists create_election_profile_after_signup on auth.users;
create trigger create_election_profile_after_signup
    after insert on auth.users
    for each row execute procedure public.create_election_profile();

grant select on public.profiles to authenticated;

-- Create admin/staff users in Supabase Authentication > Users, then insert
-- their profile records using the UUIDs shown there. Never promote public
-- registrations by a predictable username.

create table if not exists public.intrusion_alerts (
    id text primary key default gen_random_uuid()::text,
    created_at timestamptz not null default now(),
    type text not null check (
        type in (
            'BRUTE_FORCE_LOCKOUT',
            'SQL_INJECTION_BLOCKED',
            'PRIVILEGE_ESCALATION',
            'UNAUTHORIZED_ACCESS'
        )
    ),
    severity text not null check (severity in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    target text not null default 'unknown' check (char_length(target) <= 200),
    message text not null check (char_length(message) <= 1000),
    dismissed boolean not null default false,
    dismissed_at timestamptz,
    dismissed_by uuid references auth.users (id) on delete set null,
    created_by uuid references auth.users (id) on delete set null default auth.uid(),
    check (
        (dismissed and dismissed_at is not null)
        or (not dismissed and dismissed_at is null and dismissed_by is null)
    )
);

create index if not exists intrusion_alerts_created_at_idx
    on public.intrusion_alerts (created_at desc);

alter table public.intrusion_alerts enable row level security;

drop policy if exists "Election staff can read intrusion alerts"
    on public.intrusion_alerts;
create policy "Election staff can read intrusion alerts"
    on public.intrusion_alerts
    for select
    to authenticated
    using ((select public.is_election_staff()));

drop policy if exists "Clients can create active intrusion alerts"
    on public.intrusion_alerts;
create policy "Clients can create active intrusion alerts"
    on public.intrusion_alerts
    for insert
    to anon, authenticated
    with check (
        dismissed = false
        and dismissed_at is null
        and dismissed_by is null
        and (created_by is null or created_by = (select auth.uid()))
    );

drop policy if exists "Admins can restore dismissed intrusion alerts"
    on public.intrusion_alerts;
create policy "Admins can restore dismissed intrusion alerts"
    on public.intrusion_alerts
    for insert
    to authenticated
    with check ((select public.is_election_admin()));

drop policy if exists "Admins can dismiss intrusion alerts"
    on public.intrusion_alerts;
create policy "Admins can dismiss intrusion alerts"
    on public.intrusion_alerts
    for update
    to authenticated
    using ((select public.is_election_admin()))
    with check ((select public.is_election_admin()));

revoke all on public.intrusion_alerts from anon, authenticated;
grant select on public.intrusion_alerts to authenticated;
grant insert on public.intrusion_alerts to anon, authenticated;
grant update on public.intrusion_alerts to authenticated;

do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (
           select 1
           from pg_publication_tables
           where pubname = 'supabase_realtime'
             and schemaname = 'public'
             and tablename = 'intrusion_alerts'
       ) then
        execute 'alter publication supabase_realtime add table public.intrusion_alerts';
    end if;
end
$$;
