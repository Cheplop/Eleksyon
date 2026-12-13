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

    create table if not exists public.announcements (
        id uuid primary key default gen_random_uuid(),
        title text not null check (char_length(trim(title)) between 3 and 120),
        body text not null check (char_length(trim(body)) between 3 and 2000),
        created_at timestamptz not null default now(),
        created_by uuid not null references auth.users (id) on delete cascade default auth.uid()
    );

    alter table public.announcements
        add column if not exists is_final_result boolean not null default false;

    alter table public.announcements
        alter column created_by set default auth.uid();

    create index if not exists announcements_created_at_idx
        on public.announcements (created_at desc);

    alter table public.announcements enable row level security;

    drop policy if exists "Signed-in users can read announcements"
        on public.announcements;
    create policy "Signed-in users can read announcements"
        on public.announcements
        for select
        to authenticated
        using (true);

    drop policy if exists "Election staff can publish announcements"
        on public.announcements;
    create policy "Election staff can publish announcements"
        on public.announcements
        for insert
        to authenticated
        with check (
            (select public.is_election_staff())
            and created_by = (select auth.uid())
            and not is_final_result
        );

    drop policy if exists "Authors and admins can remove announcements"
        on public.announcements;
    create policy "Authors and admins can remove announcements"
        on public.announcements
        for delete
        to authenticated
        using (
            (select public.is_election_admin())
            or (
                created_by = (select auth.uid())
                and (select public.is_election_staff())
            )
        );

    revoke all on public.announcements from anon, authenticated;
    grant select, insert, delete on public.announcements to authenticated;

    create unique index if not exists announcements_single_final_result_idx
        on public.announcements (is_final_result)
        where is_final_result;

    create table if not exists public.election_control (
        id text primary key check (id = 'current'),
        election_id uuid not null unique default gen_random_uuid(),
        election_name text not null default 'Current Election',
        started_at timestamptz not null default now(),
        voting_started_at timestamptz,
        voting_open boolean not null default false,
        closed_at timestamptz,
        closed_by uuid references auth.users (id) on delete set null
    );

    alter table public.election_control
        add column if not exists election_id uuid not null default gen_random_uuid(),
        add column if not exists election_name text not null default 'Current Election',
        add column if not exists started_at timestamptz not null default now(),
        add column if not exists voting_started_at timestamptz;

    alter table public.election_control
        alter column voting_open set default false;

    create unique index if not exists election_control_election_id_key
        on public.election_control (election_id);

    insert into public.election_control (id)
    values ('current')
    on conflict (id) do nothing;

    alter table public.announcements
        add column if not exists election_id uuid;

    update public.announcements
    set election_id = (select election_id from public.election_control where id = 'current')
    where is_final_result and election_id is null;

    drop index if exists public.announcements_single_final_result_idx;

    alter table public.election_control enable row level security;

    drop policy if exists "Authenticated users can read election control"
        on public.election_control;
    create policy "Authenticated users can read election control"
        on public.election_control
        for select
        to authenticated
        using (true);

    revoke all on public.election_control from anon, authenticated;
    grant select on public.election_control to authenticated;

    create table if not exists public.election_archives (
        id uuid primary key default gen_random_uuid(),
        election_id uuid not null unique,
        election_name text not null,
        started_at timestamptz not null,
        voting_started_at timestamptz,
        closed_at timestamptz not null,
        ballot_count integer not null check (ballot_count >= 0),
        candidates jsonb not null,
        results jsonb,
        final_announcement jsonb,
        snapshot jsonb not null,
        archived_at timestamptz not null default now()
    );

    create index if not exists election_archives_archived_at_idx
        on public.election_archives (archived_at desc);

    alter table public.election_archives enable row level security;

    drop policy if exists "Admins can read archived elections"
        on public.election_archives;
    create policy "Admins can read archived elections"
        on public.election_archives
        for select
        to authenticated
        using ((select public.is_election_admin()));

    revoke all on public.election_archives from anon, authenticated;
    grant select on public.election_archives to authenticated;

    create or replace function public.is_election_voting_open()
    returns boolean
    language plpgsql
    volatile
    security definer
    set search_path = ''
    as $$
    declare
        open_state boolean;
    begin
        select voting_open
        into open_state
        from public.election_control
        where id = 'current'
        for update;

        return coalesce(open_state, false);
    end;
    $$;

    revoke all on function public.is_election_voting_open() from public, anon;
    grant execute on function public.is_election_voting_open() to authenticated;

    create or replace function public.is_election_setup_editable()
    returns boolean
    language plpgsql
    volatile
    security definer
    set search_path = ''
    as $$
    declare
        open_state boolean;
        election_closed_at timestamptz;
    begin
        select voting_open, closed_at
        into open_state, election_closed_at
        from public.election_control
        where id = 'current'
        for update;

        return found and not open_state and election_closed_at is null;
    end;
    $$;

    revoke all on function public.is_election_setup_editable() from public, anon;
    grant execute on function public.is_election_setup_editable() to authenticated;

    create or replace function public.close_election_voting()
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    begin
        if not (select public.is_election_admin()) then
            raise exception 'Only Administrators can close voting';
        end if;

        update public.election_control
        set voting_open = false,
            closed_at = coalesce(closed_at, now()),
            closed_by = coalesce(closed_by, auth.uid())
        where id = 'current'
        and voting_open;

        if not found then
            return;
        end if;
    end;
    $$;

    revoke all on function public.close_election_voting() from public, anon;
    grant execute on function public.close_election_voting() to authenticated;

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

    create table if not exists public.election_candidates (
        id text primary key,
        name text not null check (char_length(trim(name)) between 2 and 120),
        position text not null check (position in ('President', 'Vice President', 'Secretary', 'Treasurer')),
        party text not null check (char_length(trim(party)) between 1 and 120),
        platform text not null check (char_length(trim(platform)) <= 1000),
        active boolean not null default true,
        created_at timestamptz not null default now()
    );

    alter table public.election_candidates enable row level security;

    drop policy if exists "Authenticated users can read election candidates"
        on public.election_candidates;
    create policy "Authenticated users can read election candidates"
        on public.election_candidates
        for select
        to authenticated
        using (true);

    drop policy if exists "Admins can manage election candidates"
        on public.election_candidates;
    create policy "Admins can manage election candidates"
        on public.election_candidates
        for all
        to authenticated
        using (
            (select public.is_election_admin())
            and (select public.is_election_setup_editable())
        )
        with check (
            (select public.is_election_admin())
            and (select public.is_election_setup_editable())
        );

    revoke all on public.election_candidates from anon, authenticated;
    grant select, insert, update, delete on public.election_candidates to authenticated;

    create table if not exists public.election_crypto_config (
        id text primary key check (id = 'current'),
        public_key jsonb not null,
        created_at timestamptz not null default now(),
        created_by uuid references auth.users (id) on delete set null default auth.uid()
    );

    alter table public.election_crypto_config enable row level security;

    drop policy if exists "Authenticated users can read election public key"
        on public.election_crypto_config;
    create policy "Authenticated users can read election public key"
        on public.election_crypto_config
        for select
        to authenticated
        using (true);

    drop policy if exists "Admins can install election public key"
        on public.election_crypto_config;
    create policy "Admins can install election public key"
        on public.election_crypto_config
        for insert
        to authenticated
        with check ((select public.is_election_admin()));

    revoke all on public.election_crypto_config from anon, authenticated;
    grant select, insert on public.election_crypto_config to authenticated;

    create or replace function public.start_election_voting()
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        control_row public.election_control%rowtype;
    begin
        if not (select public.is_election_admin()) then
            raise exception 'Only Administrators can start voting';
        end if;

        select *
        into control_row
        from public.election_control
        where id = 'current'
        for update;

        if not found then
            raise exception 'Election control has not been initialized';
        end if;
        if control_row.voting_open then
            raise exception 'Voting is already open';
        end if;
        if control_row.closed_at is not null then
            raise exception 'This election is closed; prepare a new election instead';
        end if;
        if not exists (
            select 1
            from public.election_crypto_config
            where id = 'current'
        ) then
            raise exception 'Install a new election encryption key before starting voting';
        end if;
        if exists (
            select position_name
            from unnest(array['President', 'Vice President', 'Secretary', 'Treasurer'])
                as positions(position_name)
            where not exists (
                select 1
                from public.election_candidates
                where position = position_name
                and active
            )
        ) then
            raise exception 'Add at least one active candidate for every position before starting voting';
        end if;

        update public.election_control
        set voting_open = true,
            voting_started_at = now()
        where id = 'current';
    end;
    $$;

    revoke all on function public.start_election_voting() from public, anon;
    grant execute on function public.start_election_voting() to authenticated;

    create table if not exists public.submitted_voters (
        user_id uuid primary key references auth.users (id) on delete cascade
    );

    alter table public.submitted_voters enable row level security;

    drop policy if exists "Users can read their own vote status or staff can read all"
        on public.submitted_voters;
    create policy "Users can read their own vote status or staff can read all"
        on public.submitted_voters
        for select
        to authenticated
        using ((select auth.uid()) = user_id or (select public.is_election_staff()));

    revoke all on public.submitted_voters from anon, authenticated;
    grant select on public.submitted_voters to authenticated;

    create or replace function public.get_election_ballot_count()
    returns integer
    language sql
    stable
    security definer
    set search_path = ''
    as $$
        select count(*)::integer
        from public.submitted_voters;
    $$;

    revoke all on function public.get_election_ballot_count() from public, anon;
    grant execute on function public.get_election_ballot_count() to authenticated;
    grant execute on function public.is_election_voting_open() to authenticated;
    grant execute on function public.close_election_voting() to authenticated;

    create table if not exists public.encrypted_ballots (
        id uuid primary key default gen_random_uuid(),
        key_id text not null references public.election_crypto_config (id),
        algorithm text not null check (algorithm = 'AES-256-GCM+RSA-OAEP-SHA-256'),
        iv text not null check (char_length(iv) = 16),
        wrapped_key text not null check (char_length(wrapped_key) = 512),
        ciphertext text not null check (char_length(ciphertext) <= 10000)
    );

    alter table public.encrypted_ballots enable row level security;

    drop policy if exists "Admins can read encrypted ballots"
        on public.encrypted_ballots;
    create policy "Admins can read encrypted ballots"
        on public.encrypted_ballots
        for select
        to authenticated
        using ((select public.is_election_admin()));

    revoke all on public.encrypted_ballots from anon, authenticated;
    grant select on public.encrypted_ballots to authenticated;

    create table if not exists public.election_results (
        id text primary key check (id = 'current'),
        ballot_count integer not null check (ballot_count >= 0),
        counts jsonb not null,
        published_at timestamptz not null default now(),
        published_by uuid references auth.users (id) on delete set null
    );

    create or replace function public.clear_published_election_results()
    returns trigger
    language plpgsql
    security definer
    set search_path = ''
    as $$
    begin
        delete from public.election_results
        where id = 'current';
        return null;
    end;
    $$;

    drop trigger if exists clear_results_after_candidate_change
        on public.election_candidates;
    create trigger clear_results_after_candidate_change
        after insert or update on public.election_candidates
        for each statement execute procedure public.clear_published_election_results();

    alter table public.election_results enable row level security;

    drop policy if exists "Authenticated users can read published results"
        on public.election_results;
    create policy "Authenticated users can read published results"
        on public.election_results
        for select
        to authenticated
        using (true);

    drop policy if exists "Admins can publish election results"
        on public.election_results;
    create policy "Admins can publish election results"
        on public.election_results
        for all
        to authenticated
        using ((select public.is_election_admin()))
        with check ((select public.is_election_admin()));

    revoke all on public.election_results from anon, authenticated;
    grant select, insert, update, delete on public.election_results to authenticated;

    create or replace function public.publish_final_election_announcement(p_body text)
    returns boolean
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        control_row public.election_control%rowtype;
    begin
        if not (select public.is_election_admin()) then
            raise exception 'Only Administrators can publish final election results';
        end if;

        if char_length(trim(coalesce(p_body, ''))) not between 3 and 2000 then
            raise exception 'Final results announcement must be between 3 and 2000 characters';
        end if;

        select *
        into control_row
        from public.election_control
        where id = 'current'
        for update;

        if not found or control_row.voting_open then
            raise exception 'Close voting before publishing final results';
        end if;

        if not exists (
            select 1
            from public.election_results as results
            where results.id = 'current'
            and results.ballot_count = (
                select count(*)::integer
                from public.submitted_voters
            )
        ) then
            raise exception 'Publish the final tally before announcing results';
        end if;

        if exists (
            select 1
            from public.announcements
            where is_final_result
            and election_id = control_row.election_id
        ) then
            return false;
        end if;

        insert into public.announcements (
            title, body, created_by, is_final_result, election_id
        )
        values (
            'Official Final Election Results',
            trim(p_body),
            auth.uid(),
            true,
            control_row.election_id
        );
        return true;
    end;
    $$;

    revoke all on function public.publish_final_election_announcement(text)
        from public, anon;
    grant execute on function public.publish_final_election_announcement(text)
        to authenticated;

    create or replace function public.start_next_election(
        p_election_name text,
        p_public_key jsonb
    )
    returns uuid
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        control_row public.election_control%rowtype;
        archive_snapshot jsonb;
        archive_id uuid := gen_random_uuid();
        current_ballot_count integer;
    begin
        if not (select public.is_election_admin()) then
            raise exception 'Only Administrators can start a new election';
        end if;

        if char_length(trim(coalesce(p_election_name, ''))) not between 3 and 120 then
            raise exception 'Election name must be between 3 and 120 characters';
        end if;
        if jsonb_typeof(p_public_key) is distinct from 'object'
        or p_public_key ->> 'kty' is distinct from 'RSA'
        or coalesce(p_public_key ->> 'n', '') = ''
        or coalesce(p_public_key ->> 'e', '') = '' then
            raise exception 'A valid new RSA election public key is required';
        end if;

        select *
        into control_row
        from public.election_control
        where id = 'current'
        for update;

        if not found or control_row.voting_open or control_row.closed_at is null then
            raise exception 'Close the current election before preparing another one';
        end if;

        if not exists (
            select 1
            from public.announcements
            where is_final_result
            and election_id = control_row.election_id
        ) then
            raise exception 'Publish the current election final results before starting another election';
        end if;

        if exists (
            select 1
            from public.election_crypto_config
            where id = 'current'
            and public_key = p_public_key
        ) then
            raise exception 'The next election must use a newly generated encryption key';
        end if;

        select count(*)::integer
        into current_ballot_count
        from public.submitted_voters;

        select jsonb_build_object(
            'electionId', control_row.election_id,
            'electionName', control_row.election_name,
            'startedAt', control_row.started_at,
            'votingStartedAt', control_row.voting_started_at,
            'closedAt', control_row.closed_at,
            'ballotCount', current_ballot_count,
            'publicKey', (
                select public_key
                from public.election_crypto_config
                where id = 'current'
            ),
            'candidates', coalesce((
                select jsonb_agg(to_jsonb(candidate) order by candidate.position, candidate.name)
                from public.election_candidates as candidate
            ), '[]'::jsonb),
            'ballots', coalesce((
                select jsonb_agg(to_jsonb(ballot) order by ballot.id)
                from public.encrypted_ballots as ballot
            ), '[]'::jsonb),
            'submittedVoters', coalesce((
                select jsonb_agg(user_id order by user_id)
                from public.submitted_voters
            ), '[]'::jsonb),
            'results', (
                select to_jsonb(result)
                from public.election_results as result
                where result.id = 'current'
            ),
            'finalAnnouncement', (
                select to_jsonb(announcement)
                from public.announcements as announcement
                where announcement.is_final_result
                and announcement.election_id = control_row.election_id
                order by announcement.created_at desc
                limit 1
            )
        )
        into archive_snapshot;

        insert into public.election_archives (
            id,
            election_id,
            election_name,
            started_at,
            voting_started_at,
            closed_at,
            ballot_count,
            candidates,
            results,
            final_announcement,
            snapshot
        )
        values (
            archive_id,
            control_row.election_id,
            control_row.election_name,
            control_row.started_at,
            control_row.voting_started_at,
            control_row.closed_at,
            current_ballot_count,
            archive_snapshot -> 'candidates',
            archive_snapshot -> 'results',
            archive_snapshot -> 'finalAnnouncement',
            archive_snapshot
        );

        delete from public.encrypted_ballots
        where id is not null;
        delete from public.submitted_voters
        where user_id is not null;
        delete from public.election_results
        where id is not null;
        delete from public.election_candidates
        where id is not null;
        delete from public.election_crypto_config
        where id is not null;

        insert into public.election_crypto_config (id, public_key, created_by)
        values ('current', p_public_key, auth.uid());

        update public.election_control
        set election_id = gen_random_uuid(),
            election_name = trim(p_election_name),
            started_at = now(),
            voting_started_at = null,
            voting_open = false,
            closed_at = null,
            closed_by = null
        where id = 'current';

        return archive_id;
    end;
    $$;

    revoke all on function public.start_next_election(text, jsonb) from public, anon;
    grant execute on function public.start_next_election(text, jsonb) to authenticated;

    create or replace function public.submit_encrypted_ballot(
        p_key_id text,
        p_algorithm text,
        p_iv text,
        p_wrapped_key text,
        p_ciphertext text
    )
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        voter_id uuid := auth.uid();
        voting_is_open boolean;
    begin
        if voter_id is null or not exists (
            select 1
            from public.profiles
            where id = voter_id
            and role = 'student'
            and status = 'approved'
        ) then
            raise exception 'Only approved student voters can submit a ballot';
        end if;

        select voting_open
        into voting_is_open
        from public.election_control
        where id = 'current'
        for update;

        if not found or not voting_is_open then
            raise exception 'Voting is closed; ballots are no longer being accepted';
        end if;

        if p_key_id is distinct from 'current'
        or p_algorithm is distinct from 'AES-256-GCM+RSA-OAEP-SHA-256'
        or char_length(coalesce(p_iv, '')) <> 16
        or char_length(coalesce(p_wrapped_key, '')) <> 512
        or char_length(coalesce(p_ciphertext, '')) not between 1 and 10000
        or not exists (
            select 1
            from public.election_crypto_config
            where id = p_key_id
        ) then
            raise exception 'Invalid encrypted ballot or election key';
        end if;

        insert into public.submitted_voters (user_id)
        values (voter_id);

        insert into public.encrypted_ballots (key_id, algorithm, iv, wrapped_key, ciphertext)
        values (p_key_id, p_algorithm, p_iv, p_wrapped_key, p_ciphertext);

        delete from public.election_results
        where id = 'current';
    exception
        when unique_violation then
            raise exception using
                message = 'A ballot has already been submitted for this account',
                errcode = '23505';
    end;
    $$;

    revoke all on function public.submit_encrypted_ballot(text, text, text, text, text)
        from public, anon;
    grant execute on function public.submit_encrypted_ballot(text, text, text, text, text)
        to authenticated;

    create or replace function public.reset_election_ballots()
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    begin
        if not (select public.is_election_admin()) then
            raise exception 'Only Administrators can reset election ballots';
        end if;

        if not (select public.is_election_setup_editable()) then
            raise exception 'Election ballots can only be reset while voting is being prepared';
        end if;

        delete from public.encrypted_ballots
        where id is not null;
        delete from public.submitted_voters
        where user_id is not null;
        delete from public.election_results
        where id is not null;
    end;
    $$;

    revoke all on function public.reset_election_ballots() from public, anon;
    grant execute on function public.reset_election_ballots() to authenticated;

    create or replace function public.restore_election_snapshot(
        p_candidates jsonb,
        p_ballots jsonb,
        p_voters jsonb,
        p_results jsonb,
        p_public_key jsonb
    )
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    begin
        if not (select public.is_election_admin()) then
            raise exception 'Only Administrators can restore election data';
        end if;

        if jsonb_typeof(p_candidates) <> 'array'
        or jsonb_typeof(p_ballots) <> 'array'
        or jsonb_typeof(p_voters) <> 'array'
        or jsonb_typeof(p_results) <> 'object'
        or (p_public_key is not null and jsonb_typeof(p_public_key) not in ('object', 'null')) then
            raise exception 'Invalid election backup data';
        end if;

        if not exists (
            select 1
            from public.election_crypto_config
            where id = 'current'
        ) then
            if coalesce(jsonb_typeof(p_public_key) = 'object', false) then
                insert into public.election_crypto_config (id, public_key, created_by)
                values ('current', p_public_key, auth.uid());
            elsif jsonb_array_length(p_ballots) > 0 then
                raise exception 'The backup contains ballots but no election public key';
            end if;
        elsif coalesce(jsonb_typeof(p_public_key) = 'object', false) and not exists (
            select 1
            from public.election_crypto_config
            where id = 'current'
            and public_key = p_public_key
        ) then
            raise exception 'The backup encryption key does not match this election';
        end if;

        delete from public.encrypted_ballots
        where id is not null;
        delete from public.submitted_voters
        where user_id is not null;
        delete from public.election_results
        where id is not null;
        delete from public.election_candidates
        where id is not null;

        insert into public.election_candidates (id, name, position, party, platform, active)
        select c.id, c.name, c.position, c.party, c.platform, coalesce(c.active, true)
        from jsonb_to_recordset(p_candidates) as c(
            id text,
            name text,
            position text,
            party text,
            platform text,
            active boolean
        );

        insert into public.submitted_voters (user_id)
        select value::uuid
        from jsonb_array_elements_text(p_voters);

        insert into public.encrypted_ballots (
            id, key_id, algorithm, iv, wrapped_key, ciphertext
        )
        select b.id, b.key_id, b.algorithm, b.iv, b.wrapped_key, b.ciphertext
        from jsonb_to_recordset(p_ballots) as b(
            id uuid,
            key_id text,
            algorithm text,
            iv text,
            wrapped_key text,
            ciphertext text
        );

        if (p_results ->> 'published_at') is not null then
            insert into public.election_results (
                id, ballot_count, counts, published_at, published_by
            )
            values (
                'current',
                (p_results ->> 'ballot_count')::integer,
                p_results -> 'counts',
                (p_results ->> 'published_at')::timestamptz,
                auth.uid()
            );
        end if;
    end;
    $$;

    revoke all on function public.restore_election_snapshot(jsonb, jsonb, jsonb, jsonb, jsonb)
        from public, anon;
    grant execute on function public.restore_election_snapshot(jsonb, jsonb, jsonb, jsonb, jsonb)
        to authenticated;

    create or replace function public.restore_election_application_snapshot(
        p_profiles jsonb,
        p_candidates jsonb,
        p_ballots jsonb,
        p_voters jsonb,
        p_results jsonb,
        p_public_key jsonb,
        p_alerts jsonb,
        p_announcements jsonb
    )
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    begin
        if not (select public.is_election_admin()) then
            raise exception 'Only Administrators can restore application data';
        end if;

        if coalesce(jsonb_typeof(p_profiles) <> 'array', true)
        or coalesce(jsonb_typeof(p_alerts) <> 'array', true)
        or coalesce(jsonb_typeof(p_announcements) <> 'array', true)
        or not exists (
            select 1
            from jsonb_to_recordset(p_profiles) as p(
                id uuid,
                role text,
                status text
            )
            where p.id = (select auth.uid())
                and p.role = 'admin'
                and p.status = 'approved'
        ) then
            raise exception 'Invalid backup: it must include the current approved Administrator profile';
        end if;

        if exists (
            select 1
            from jsonb_to_recordset(p_profiles) as p(id uuid)
            left join auth.users as u on u.id = p.id
            where u.id is null
        ) then
            raise exception 'Backup profiles refer to Supabase Auth accounts that do not exist in this project';
        end if;

        perform public.restore_election_snapshot(
            p_candidates,
            p_ballots,
            p_voters,
            p_results,
            p_public_key
        );

        delete from public.announcements
        where id is not null;
        insert into public.announcements (
            id,
            title,
            body,
            created_at,
            created_by,
            is_final_result,
            election_id
        )
        select
            a.id,
            a.title,
            a.body,
            a.created_at,
            a.created_by,
            coalesce(a.is_final_result, a.title = 'Official Final Election Results'),
            case
                when coalesce(a.is_final_result, a.title = 'Official Final Election Results')
                    then coalesce(
                        a.election_id,
                        (select election_id from public.election_control where id = 'current')
                    )
                else a.election_id
            end
        from jsonb_to_recordset(p_announcements) as a(
            id uuid,
            title text,
            body text,
            created_at timestamptz,
            created_by uuid,
            is_final_result boolean,
            election_id uuid
        );

        delete from public.intrusion_alerts
        where id is not null;
        insert into public.intrusion_alerts (
            id,
            created_at,
            type,
            severity,
            target,
            message,
            dismissed,
            dismissed_at,
            dismissed_by,
            created_by
        )
        select
            a.id,
            a.created_at,
            a.type,
            a.severity,
            a.target,
            a.message,
            a.dismissed,
            a.dismissed_at,
            a.dismissed_by,
            a.created_by
        from jsonb_to_recordset(p_alerts) as a(
            id text,
            created_at timestamptz,
            type text,
            severity text,
            target text,
            message text,
            dismissed boolean,
            dismissed_at timestamptz,
            dismissed_by uuid,
            created_by uuid
        );

        delete from public.profiles
        where id is not null;
        insert into public.profiles (
            id,
            login_id,
            student_id,
            account_type,
            full_name,
            role,
            status,
            created_at
        )
        select
            p.id,
            p.login_id,
            p.student_id,
            p.account_type,
            p.full_name,
            p.role,
            p.status,
            p.created_at
        from jsonb_to_recordset(p_profiles) as p(
            id uuid,
            login_id text,
            student_id text,
            account_type text,
            full_name text,
            role text,
            status text,
            created_at timestamptz
        );
    end;
    $$;

    revoke all on function public.restore_election_application_snapshot(
        jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb
    ) from public, anon;
    grant execute on function public.restore_election_application_snapshot(
        jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb
    ) to authenticated;

    create or replace function public.restore_election_application_snapshot_v2(
        p_profiles jsonb,
        p_candidates jsonb,
        p_ballots jsonb,
        p_voters jsonb,
        p_results jsonb,
        p_public_key jsonb,
        p_alerts jsonb,
        p_announcements jsonb,
        p_archives jsonb,
        p_election_state jsonb
    )
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        current_control public.election_control%rowtype;
    begin
        if not (select public.is_election_admin()) then
            raise exception 'Only Administrators can restore application data';
        end if;
        if jsonb_typeof(p_archives) is distinct from 'array'
        or jsonb_typeof(p_election_state) is distinct from 'object'
        or jsonb_typeof(p_election_state -> 'votingOpen') is distinct from 'boolean'
        or nullif(p_election_state ->> 'electionId', '') is null
        or nullif(p_election_state ->> 'electionName', '') is null
        or nullif(p_election_state ->> 'startedAt', '') is null then
            raise exception 'Invalid election archive or current election status in backup';
        end if;

        select *
        into current_control
        from public.election_control
        where id = 'current'
        for update;

        if not found then
            raise exception 'Election control has not been initialized';
        end if;
        if current_control.closed_at is not null
        and nullif(p_election_state ->> 'closedAt', '') is null then
            raise exception 'A closed election cannot be reopened by restoring a backup';
        end if;
        if current_control.closed_at is not null
        and coalesce((p_election_state ->> 'votingOpen')::boolean, false) then
            raise exception 'A closed election cannot be reopened by restoring a backup';
        end if;

        perform public.restore_election_application_snapshot(
            p_profiles,
            p_candidates,
            p_ballots,
            p_voters,
            p_results,
            p_public_key,
            p_alerts,
            p_announcements
        );

        delete from public.election_archives
        where id is not null;
        insert into public.election_archives (
            id,
            election_id,
            election_name,
            started_at,
            voting_started_at,
            closed_at,
            ballot_count,
            candidates,
            results,
            final_announcement,
            snapshot,
            archived_at
        )
        select
            archive.id,
            archive.election_id,
            archive.election_name,
            archive.started_at,
            archive.voting_started_at,
            archive.closed_at,
            archive.ballot_count,
            archive.candidates,
            archive.results,
            archive.final_announcement,
            archive.snapshot,
            archive.archived_at
        from jsonb_to_recordset(p_archives) as archive(
            id uuid,
            election_id uuid,
            election_name text,
            started_at timestamptz,
            voting_started_at timestamptz,
            closed_at timestamptz,
            ballot_count integer,
            candidates jsonb,
            results jsonb,
            final_announcement jsonb,
            snapshot jsonb,
            archived_at timestamptz
        );

        update public.election_control
        set election_id = (p_election_state ->> 'electionId')::uuid,
            election_name = p_election_state ->> 'electionName',
            started_at = (p_election_state ->> 'startedAt')::timestamptz,
            voting_started_at = nullif(p_election_state ->> 'votingStartedAt', '')::timestamptz,
            voting_open = (p_election_state ->> 'votingOpen')::boolean,
            closed_at = nullif(p_election_state ->> 'closedAt', '')::timestamptz,
            closed_by = nullif(p_election_state ->> 'closedBy', '')::uuid
        where id = 'current';
    end;
    $$;

    revoke all on function public.restore_election_application_snapshot_v2(
        jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb
    ) from public, anon;
    grant execute on function public.restore_election_application_snapshot_v2(
        jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb
    ) to authenticated;

    do $$
    declare
        table_name text;
    begin
        if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
            foreach table_name in array array[
                'election_candidates',
                'election_results',
                'encrypted_ballots',
                'announcements',
                'election_control'
            ]
            loop
                if not exists (
                    select 1
                    from pg_publication_tables
                    where pubname = 'supabase_realtime'
                    and schemaname = 'public'
                    and tablename = table_name
                ) then
                    execute format(
                        'alter publication supabase_realtime add table public.%I',
                        table_name
                    );
                end if;
            end loop;
        end if;
    end
    $$;

    grant usage on schema public to authenticated;

    grant select on public.profiles to authenticated;
    grant update (status) on public.profiles to authenticated;
    grant select on public.election_control to authenticated;

    grant select, insert, delete on public.announcements to authenticated;

    grant select on public.intrusion_alerts to authenticated;
    grant insert on public.intrusion_alerts to anon, authenticated;
    grant update on public.intrusion_alerts to authenticated;

    grant select, insert, update, delete on public.election_candidates to authenticated;
    grant select, insert on public.election_crypto_config to authenticated;
    grant select on public.submitted_voters to authenticated;
    grant select on public.encrypted_ballots to authenticated;
    grant select, insert, update, delete on public.election_results to authenticated;

    grant execute on function public.is_election_staff() to authenticated;
    grant execute on function public.is_election_admin() to authenticated;
    grant execute on function public.get_election_ballot_count() to authenticated;
    grant execute on function public.submit_encrypted_ballot(text, text, text, text, text)
        to authenticated;
    grant execute on function public.reset_election_ballots() to authenticated;
    grant execute on function public.restore_election_snapshot(jsonb, jsonb, jsonb, jsonb, jsonb)
        to authenticated;
    grant execute on function public.restore_election_application_snapshot(
        jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb
    ) to authenticated;
