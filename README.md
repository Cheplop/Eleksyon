# Eleksyon

Eleksyon is an online voting system for university students.

## Supabase account setup

Account authentication, profiles, candidates, encrypted ballots, published
results, intrusion alerts, and announcements use Supabase. Audit logs and
account lockouts remain in this browser's localStorage. Signed-in sessions
automatically time out after 2 minutes without activity.

1. Create a Supabase project.
2. In the Supabase SQL Editor, run the latest
   [`supabase/schema.sql`](./supabase/schema.sql), even if you previously ran an
   earlier version of it.
   Existing profiles are preserved as approved; new registrations are pending
   until an administrator approves them. The schema also creates shared
   candidate, ballot, results, intrusion-alert, and announcement tables with
   access policies.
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

If the app reports `permission denied` for a table or function, run the complete
latest `supabase/schema.sql` in the Supabase project whose URL is configured in
`.env.local`. Confirm the SQL Editor reports success, then sign out and back in.
Do not solve permission errors by putting a service-role key in the browser app.
If preparing an election reports `DELETE requires a WHERE clause`, the project
is still running an older election-start function. Apply the complete latest
schema file, confirm it succeeds, then refresh the app before trying again.

## Test accounts

Use these demo accounts after they have been created and approved in Supabase:

| Role | Sign-in ID |
| --- | --- |
| Admin | `durain.jussyjay@gmail.com` |
| Staff | `jvzxydvrain@gmail.com` |
| Student | `2024304880` |

Passwords are intentionally not included in this README. Share them with the
demo audience through a private channel, and rotate them after the demo.

## Shared voting and ballot encryption

### Starting the first election

1. Sign in as an Administrator. Add at least one active candidate for each
   position in **Overview & Candidates**.
2. Open **Election Setup & Backup** and generate the election key. The
   password-protected private-key JSON file downloads to your browser's
   **Downloads** folder; it is not placed in the project folder or Supabase.
3. Move the file to secure storage and keep its passphrase separately. Return
   to **Overview & Candidates** and choose **Enable Voting** once the key and
   all positions are ready. The setup checklist also links to key setup and
   enables voting when setup is complete.

Supabase stores only the public key. The Admin must select the matching
private-key file and enter its passphrase later to publish results. Share the
file and passphrase separately and securely with trusted election Admins who
need to publish results.

Each ballot is encrypted with a new AES-256-GCM key and IV; that AES key is
wrapped using the election RSA public key. The encrypted ballot is stored
without a voter ID, while a separate database record enforces one ballot per
approved student. Only an Admin with the matching private-key file can decrypt
and publish a tally. The private key is unlocked in memory for that browser
session and is never included in a database backup.

The private key cannot be recovered if its file and passphrase are lost.
Published tallies are stored in Supabase and update live for signed-in viewers.
While an Admin is online with the private key unlocked, new ballots trigger an
automatic decrypt-and-publish refresh. If no Admin is online with the key
unlocked, the tally waits until an Admin returns; a new vote clears the prior
tally in the meantime. Old `eleksyon-v2` backups contain
browser-local ballots encrypted by a different key and cannot be restored into
the shared election database; existing browser-local ballots are not migrated.

When voting ends, an Admin can choose **Close Voting** in **Election Setup &
Backup**. Closing is permanent for the current election: the database rejects
new ballots and locks candidate changes and vote resets. After unlocking the
private key, choose **Publish Final Results & Announcement** to decrypt the
final tally and publish one official results notice for all signed-in users.
To prepare another election, first publish the current election's final
results. In **Election Setup & Backup**, open **Voting Control** and use
**Prepare Another Election** to enter a name and create a fresh encryption key. The browser
downloads a named private-key JSON file to its **Downloads** folder. Save that
file and remember its passphrase before confirming. Confirming archives the
previous election and installs the matching public key in Supabase; the private
key file itself is never uploaded. Then go to **Overview & Candidates**, add
at least one active candidate per position, and select **Enable Voting** from
the setup checklist (or return to **Election Setup & Backup**). The database
requires an installed key and candidates for every position before opening
voting. Starting a new election clears the active voter-submission records, so
eligible users can vote once in that election.

The **Archived Elections** section is read-only and retains previous election
ballots, voter participation records, candidates, tallies, and final
announcements. Archive access is restricted to Admins. Each archive contains
encrypted ballots, but not its private key: retain every election's private-key
file and passphrase separately if you may need to decrypt or independently
verify that election later. Backups include the archive snapshots and current
election setup/open/closed state; restoring an open backup never reopens an
election that is already closed.

Intrusion alerts are shared between signed-in Admin and Election Staff accounts.
New alerts appear live while a staff dashboard is open, and only Admins can
dismiss them. On the first Admin dashboard load, existing alerts in that
browser are moved into the shared table. Re-run `supabase/schema.sql` in the
SQL Editor for an existing project to add the tables, access policies, and
Realtime publication required for automatic live tallying. Election Staff and
Admins can publish campus announcements for all signed-in users; Staff can
remove their own notices, and Admins can remove any notice.

Admins can download a complete application-data backup from **Election Setup &
Backup**. It includes public profile records, current election data and setup
state, archived elections, announcements, intrusion alerts, and the current
browser's most recent 200 audit entries and lockouts. It does not create,
remove, or include Supabase Auth accounts or passwords, so matching Auth users
(with the same UUIDs) must already exist in the target project to restore
profile records. Treat backups as confidential: they contain student profile
information, voter participation records, and encrypted ballots. The
password-protected private election keys are kept separately and are never
included. Audit logs and lockouts are local to the browser that creates or
restores the backup.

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
