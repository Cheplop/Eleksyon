# Eleksyon

Eleksyon is an online voting system for university students.

## Supabase account setup

Account authentication, profiles, and intrusion alerts use Supabase. Candidate
data, ballots, audit logs, and lockouts still use this browser's localStorage.

1. Create a Supabase project.
2. In the Supabase SQL Editor, run the latest
   [`supabase/schema.sql`](./supabase/schema.sql), even if you previously ran an
   earlier version of it.
   Existing profiles are preserved as approved; new registrations are pending
   until an administrator approves them. The schema also creates the shared
   intrusion-alert table and enables live alert updates for election staff.
3. In Supabase Authentication settings, disable email confirmation for this
   classroom demo. Student IDs map to synthetic addresses at `eleksyon.app`,
   so student confirmation emails cannot be delivered.
4. Copy `.env.example` to `.env.local` and put the Project URL and
   **publishable** key in the matching `VITE_` variables. `.env.local` is
   ignored by Git.
5. Run `npm install`, then `npm run dev`; open the local URL printed by Vite.
   Do not launch `index.html` directly or use Live Server. Restart Vite after
   changing `.env.local`.
6. To create admin/staff accounts without student IDs, create each user in
   **Supabase Dashboard → Authentication → Users → Add user**. Use an email
   address you control and set its password there. Copy each user's UUID from
   the Users list. Then replace the UUID placeholders and run this in the SQL
   Editor:

   ```sql
   insert into public.profiles
       (id, login_id, student_id, account_type, full_name, role, status)
   values
       ('PASTE-ADMIN-AUTH-UUID-HERE'::uuid, 'admin', null, 'staff',
        'Election Administrator', 'admin', 'approved'),
       ('PASTE-STAFF-AUTH-UUID-HERE'::uuid, 'staff', null, 'staff',
        'Election Staff', 'staff', 'approved');
   ```

   Admin/staff sign in with the email and password created in Supabase Auth.
   Their `login_id` (`admin` or `staff`) is an internal username; their
   `student_id` remains `NULL`. Public registration always creates a pending
   student profile. The database trigger rejects reserved usernames and never
   trusts a role or account type sent by the browser, preventing someone from
   registering as admin/staff.

Intrusion alerts are shared between signed-in Admin and Election Staff accounts.
New alerts appear live while a staff dashboard is open, and only Admins can
dismiss them. On the first Admin dashboard load, existing alerts in that
browser are moved into the shared table. Re-run `supabase/schema.sql` in the
SQL Editor for an existing project to add the table and access policies.

The project URL and publishable key are public client configuration, not
secrets. Vite injects them into browser code at runtime/build time, so moving
them to `.env.local` keeps them out of Git but does not hide them from users.
Never put a database password, service-role key, or secret key in a `VITE_`
variable.

Supabase Auth stores salted bcrypt password hashes in its protected
`auth.users.encrypted_password` column. To verify the storage for a classroom
demonstration, run this query in the Supabase SQL Editor:

```sql
select
    email,
    encrypted_password like '$2%' as is_bcrypt_hash,
    length(encrypted_password) as hash_length
from auth.users;
```

The SQL Editor is privileged; do not expose hash values in screenshots,
application pages, or shared logs. This query verifies the bcrypt format
without revealing the password hashes. The app deliberately never requests
them.
