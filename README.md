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
```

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

## Running the api bos config

```bash
npm run start

# or with pm2 ecosystem.config.js to use with mode cluster:
pm2 start ecosystem.config.js

# or with pm2:
pm2 start dist/index.js --name spinal-organ-api-bos-config-<SERVER_PORT>
```
