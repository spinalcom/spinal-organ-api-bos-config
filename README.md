# spinal-organ-api-bos-config

Api server that handles most of possible queries to spinalhub - More secured than regular api-server.

## Installation

### Install `spinalcom-utils`

You can install `spinalcom-utils` by running the following command:

```bash
git clone https://github.com/spinalcom/spinalcom-utils.git
cd spinalcom-utils
npm install
npm link
```

For more information about spinalcom-utils, visit the [documentation](https://github.com/spinalcom/spinalcom-utils/blob/master/README.md)

### Install `spinal-organ-api-bos-config`

You can install `spinal-organ-api-bos-config` by running the following commands:

```bash
git clone https://github.com/spinalcom/spinal-organ-api-bos-config.git
cd spinal-organ-api-bos-config
spinalcom-utils i
```

### Requirements

You must have a .env file at the root of the project with the following variables :

```bash
USER_ID=XXX
USER_MDP="XXXXXXXXXXX"
HUB_HOST=XXXXXXXX
HUB_PORT=XXXXX
HUB_PROTOCOL="XXXX"                         # http or https
SERVER_PORT="XXXX"                          # Port on which the server will listen ideally HUB_PORT+7

CONFIG_DIRECTORY_PATH="/__users__/admin/"
CONFIG_FILE_NAME="BOSConfig"
WEBSOCKET_ALERT_TIME="60000"
ORGAN_NAME="xxxxxxxxxx"                     # Name of the organ. Used by monitoring platform.
CORS_ALLOWED_ORIGINS="https://wall-a.example.com,https://wall-b.example.com" # SpinalWall/interfaces allowed to initiate a login

# Must be unique per project and identical in the matching SpinalWall .env.
AUTH_COOKIE_NAME="token_myproject"
AUTH_COOKIE_DOMAIN="spinalcom.com"
AUTH_COOKIE_SECURE="true"
AUTH_COOKIE_SAME_SITE="lax"

RUN_STARTUP_TASK="1"                        # or "0" to disable the startup task ( calling specific api routes)

# Optional admin account lockout policy (defaults shown below)
ADMIN_LOGIN_MAX_ATTEMPTS="5"
ADMIN_LOGIN_LOCKOUT_MS="900000"             # 15 minutes
ADMIN_TOKEN_TTL_MINUTES="1440"              # Admin token lifetime in minutes; positive integer, no upper limit

```

When the local `admin` account is created for the first time, a cryptographically
random password is written to `.admin-initial-password`. The file is readable
only by its owner (`0600`), ignored by Git and automatically deleted after the
administrator changes the password. The password cannot be supplied through
the environment.

The API only accepts the authentication token from the `Authorization` header, the
session cookie, the `x-access-token` header or the body; never from the URL query
string (`?token=`). Websocket clients pass it in `auth.token` (or rely on the cookie).
An account flagged `mustChangePassword` is answered `403 PASSWORD_CHANGE_REQUIRED`
everywhere except `/api/v1/session`, `/api/v1/session/logout` and `/api/v1/update_user_password`.
After a successful password change, the API attempts to replace the current
session with a new token from the same account. Browser clients receive it only
in the HttpOnly cookie. If `sessionRenewed` is `false`, the password was changed
but the user needs to sign in again.
### BOS signing key and authentication platform client secret

On the first startup of a fresh or legacy graph, if `BOS_TOKEN_SECRET` is
unset or empty, the BOS API generates a random 32-byte Base64 key and saves
it in its server-side `.env` (written with mode `0600`). Start only one
process for this step. For multi-host or read-only deployments, generate the
key once with `openssl rand -base64 32` and inject it from your deployment's
secret store. Keep it stable and backed up separately from the graph; all
BOS API processes serving the same graph need the same root. If a graph
already uses a root and the key is missing, restore it instead of generating
another one.
BOS derives separate keys for local JWT signing and graph encryption. Do not
share this root with the Auth service or change Auth's JWT key. Rotating the
BOS root requires migrating encrypted graph data and planning for session
invalidation.

When upgrading an existing deployment, stop old BOS API processes and start
one upgraded process per graph before starting additional workers. On startup,
BOS encrypts the old signing key and removes the plaintext key from the graph.
Existing local JWTs remain valid only while registered in the graph and until
their original expiration or 24 hours after migration, whichever comes first.
Restarts do not extend that window. If the graph has a client secret encrypted
with `BOS_AUTH_SECRET_KEY`, supply that old key during the upgrade so BOS can
re-encrypt the existing secret. Remove the old variable after the migration
has persisted for every affected graph. No platform re-registration is needed.

Enter the Auth client secret when registering the platform. BOS encrypts it
with AES-256-GCM in the configuration graph and does not return it to the
browser. Use HTTPS for the BOS portal, BOS API and the registered Auth URL.
`AUTH_CLIENT_SECRET` is no longer read.

For an older BOS that is already registered but has no saved client secret:

1. In Auth, open the existing platform and verify that its client ID matches
   the one recorded in BOS. Do not create a new platform.
2. Select **Rotate client secret**. This invalidates the previous secret and
   displays the new one once, without changing the platform ID or profile assignments.
3. In the BOS authentication platform settings, choose **Configure client
   secret** and enter the new value. BOS verifies it with Auth before saving
   it. Keep the existing registration; do not use **Register**.
4. Synchronize with Auth. Use the same BOS action after rotating the secret
   later; no restart is needed to update the stored client secret.

HTTP loopback recovery is enabled by default for existing registrations on
`http://localhost`, `http://127.0.0.1` or `http://[::1]`. Auth must be reachable
on the BOS API process's own loopback interface; `localhost` secret requests
connect to `127.0.0.1` without redirects or proxies. Set
`BOS_ALLOW_HTTP_LOOPBACK_AUTH=false` in production and restart the BOS API to
disable this exception. New registrations still require HTTPS.

BOS renews its platform token just before expiry or when Auth rejects it
during login, synchronization, verification, or revocation; it retries a
failed request at most once. Without a stored client secret, BOS can only
exchange the previous token within Auth's renewal grace period. Rejected user
or application tokens are not refreshed this way.

Auth sends a fresh 60-second `AuthPlatform` token to BOS for synchronization
and login configuration. Each token is scoped to the recipient platform and
one operation. BOS validates the token with its registered Auth service;
the old permanent `TokenAdminBos` credential is no longer accepted. Update
both services together. No new secret or platform re-registration is required.

`AUTH_COOKIE_NAME` accepts letters, digits, `_` and `-`. Giving each project a
different name prevents project sessions from overwriting one another. The API
and SpinalWall must use the same name and domain so they address the same
cookie. Note that a cookie scoped to `spinalcom.com` is still sent by browsers
to every `*.spinalcom.com` host; full transport isolation requires a distinct
parent domain per project or a server-side token handoff.

The ecosystem.config is setup to run in cluster mode with `1` instance, if you want to change the number of instances, add in the .env `PM2_INSTANCES=` a `number` or `max` to use the maximum of threads of the computer.

```bash
PM2_INSTANCES=2
```

With `RUN_STARTUP_TASK="1"` (it is implemented in spinal-organ-api-server, see
its README), a single instance listens right away, then loads the node snapshot
back, runs the startup task in the background and writes a fresh snapshot
(`snapshots/nodes.json`) once it is done, for the next start.

With several instances, the instances split the
startup task between them (it is implemented in spinal-organ-api-server, see
its README) : the first `FAST_START_INSTANCES` instances (1 by default) listen
right away and only load the node snapshot in the background, the others run
the startup task then listen, and one of them writes the node snapshot
(`snapshots/nodes.json`) once its startup task is done, for the next start.
`SNAPSHOT_AFTER_PRELOAD="0"` turns that snapshot off.

```bash
FAST_START_INSTANCES=1       # OPTIONAL | default 1 | instances that listen right away
SNAPSHOT_AFTER_PRELOAD=1     # OPTIONAL | default 1 | write the node snapshot after the startup task
```

The roles are worked out from `PM2_INSTANCES` : after a `pm2 scale`, update it
in the .env too.

Without PM2 (Docker for instance), set `STARTUP_ROLE=fast` or
`STARTUP_ROLE=preload` on each service instead : it takes precedence over the
PM2 index. Share the `snapshots/` folder between the services (a volume).

After it's launched in pm2 you can change the number of instances via

```bash
pm2 scale <process_name_in_pm2> <number_of_instances>
# ex: pm2 scale spinal-api-server-8816-8810 3
```

### Hub account routes: credentials in the body only

The hub account routes are relayed only in POST, with the credentials in the body (JSON or
form-urlencoded): `/api/user_id`, `/api/admin_id`, `/api/new_account`, `/api/change_user_password`,
`/api/delete_account`, `/api/change_user_password_by_admin`, `/api/delete_account_by_admin` and
`/api/change_account_rights_by_admin`. Body fields: `username`, `password`, `oldPassword`,
`newPassword`, `userId`, `targetUsername`, `adminId`, `adminPassword`, `rights`.

The former GET routes put the password in the URL (`/get_user_id?u=&p=`, `/get_change_user_password?op=&np=`...),
where browsers, proxies and logs keep it (security audit 7.7.4.5). They now answer `410 Gone` and
name the POST route to use. `/get_new_password` is no longer served at all.

`spinal-core-connectorjs` (2.5.x) still calls the GET routes: the hub applications served by this
API (drive, admin...) cannot log in through it until they use a version that sends POST. During that
migration only, `HUB_LEGACY_GET_AUTH_ROUTES="true"` relays the GET routes again.

### Write access by context (audit 7.1.4.2)

A profile reads the contexts it is given, and **modifies only the contexts listed as writable** in it: none by default. Creating, updating, moving, linking or deleting an object through `/api/v1` and `/api/v2` needs write access on every object the request loads; the admin profile may modify everything.

- A request is a write unless it is a `GET` or a route listed in `src/security/writeAccess.ts` (`READ_ONLY_ROUTES`, the `POST` routes that only read). A new `POST` route is therefore refused to a read-only profile until it is listed there.
- Profiles: `writableContextIds` (create and update) and `unauthorizeWriteContextIds` (update). Each context in a profile answer carries `writable: true|false`.

**When deploying**, give the write access back to the profiles that create or change objects, otherwise they get `401` on every write:

```bash
npm run grant:write-access                                              # shows each profile: what it reads, what it modifies
npm run grant:write-access -- --profile "Technicien" --contexts "Tickets"           # what it would change
npm run grant:write-access -- --profile "Technicien" --contexts "Tickets" --apply
npm run grant:write-access -- --all-profiles --contexts all --apply                 # every profile keeps the behavior it had before
```

## Running the api bos config

```bash
npm run start

# or with pm2 ecosystem.config.js to use with mode cluster:
pm2 start ecosystem.config.js

# or with pm2:
pm2 start dist/index.js --name spinal-organ-api-bos-config-<SERVER_PORT>
```

## .env check at startup

The API checks its `.env` before anything else and stops with a message naming
each wrong variable (hub credentials or template values, ports, CORS origins,
SameSite, certificates in https). Risky production settings are only warned
(`BOS_ALLOW_HTTP_LOOPBACK_AUTH`, `LOG_BODY`, `HUB_LEGACY_GET_AUTH_ROUTES`,
`NODE_TLS_REJECT_UNAUTHORIZED=0`). `ENV_CHECK=warn` starts anyway (emergency
only).

`npm run setup:env` completes `.env` from `.env copy`: hub, port, session
cookie, portal origin (CORS), production settings. It keeps the values already
set, copies the previous `.env` to `.env.bak-<date>` and never prints a secret.
It does not write `BOS_TOKEN_SECRET`: when it is empty, the API generates it on
its first start, only if the graph has no root key yet.

```bash
npm run setup:env -- --from ../spinal-apps-portail-bos    # reuse the portal cookie name and domain
npm run setup:env -- --answers bos.json --yes             # scripted install
npm run check:env -- --with ../spinal-apps-portail-bos    # do both .env agree?
```
