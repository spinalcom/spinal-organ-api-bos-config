# spinal-organ-api-bos-config

API du BOS : elle sert le portail (`spinal-apps-portail-bos`) et les applications externes, en
contrôlant pour chaque requête le profil de l'utilisateur (contextes visibles, contextes
modifiables, applications, routes). Elle s'appuie sur `spinal-organ-api-server` pour les routes
`/api/v1` et `/api/v2`, et sur `spinal-organ-auth` pour l'authentification.

```
 navigateur ──► portail (spinal-apps-portail-bos) ──► API BOS (ce dépôt) ──► hub (SpinalHub)
                                                        │
                                                        └──► Auth (spinal-organ-auth) ──► hub
```

- **Sommaire** : [Installation](#installation) · [Premier démarrage](#premier-démarrage) ·
  [Production](#mise-en-production) · [Mise à jour](#mise-à-jour-dune-installation-existante) ·
  [Dépannage](#dépannage) · [Référence](#référence)

## Installation

### Prérequis

- Node.js 20 ou plus récent, `npm`, et `pm2` pour l'exploitation (`npm i -g pm2`).
- Un hub SpinalHub démarré, et un compte hub pour cette API (identifiant numérique + mot de passe).
- Une instance Auth (`spinal-organ-auth`) joignable, en HTTPS en production.
- `spinalcom-utils` :

  ```bash
  git clone https://github.com/spinalcom/spinalcom-utils.git
  cd spinalcom-utils && npm install && npm link
  ```

### 1. Récupérer et installer

```bash
git clone https://github.com/spinalcom/spinal-organ-api-bos-config.git
cd spinal-organ-api-bos-config
spinalcom-utils i
```

### 2. Créer le `.env`

```bash
npm run setup:env
```

La commande part du modèle `.env copy`, pose les questions nécessaires (hub, port, cookie de
session, URL du portail, production ou non), garde les valeurs déjà présentes, sauvegarde l'ancien
`.env` en `.env.bak-<date>` et n'affiche jamais un secret.

Le nom et le domaine du cookie de session doivent être **identiques dans le portail**. Si le
portail est déjà installé, reprenez ses valeurs :

```bash
npm run setup:env -- --from ../spinal-apps-portail-bos
```

Valeurs indispensables (le détail de chaque variable est dans `.env copy`) :

| Variable | Rôle |
|---|---|
| `USER_ID`, `USER_MDP` | compte hub utilisé par l'API |
| `HUB_PROTOCOL`, `HUB_HOST`, `HUB_PORT` | adresse du hub |
| `SERVER_PORT` | port d'écoute de l'API (idéalement `HUB_PORT + 7`) |
| `SERVER_PROTOCOL`, `SSL_CERT_PATH`, `SSL_KEY_PATH` | HTTPS servi par Node (sinon derrière un proxy TLS) |
| `AUTH_COOKIE_NAME`, `AUTH_COOKIE_DOMAIN` | cookie de session, **mêmes valeurs que le portail**, nom unique par projet (`token_<projet>`) |
| `CORS_ALLOWED_ORIGINS` | URL du portail et des interfaces autorisées, séparées par des virgules |
| `ORGAN_NAME` | nom de l'organe pour la plateforme de monitoring |

#### Démarrage en cluster (rôles des instances)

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

### 3. Vérifier, compiler, démarrer

```bash
npm run check:env -- --with ../spinal-apps-portail-bos   # le .env est-il valide et cohérent avec le portail ?
npm run build
pm2 start ecosystem.config.js                            # ou : npm run start
pm2 save
```

`ecosystem.config.js` démarre `spinal-api-bos-config-<SERVER_PORT>` en mode cluster, avec
`PM2_INSTANCES` instances (1 par défaut).

## Premier démarrage

1. **Compte admin local** : au premier démarrage, l'API crée un administrateur nommé `admin-`
   suivi de 6 caractères aléatoires (par exemple `admin-k7m2qx`).
   - Son **nom** est écrit dans `.admin-username` et rappelé dans les logs à chaque démarrage
     (`Admin user: …`). Ce fichier est conservé ; s'il est supprimé, il est réécrit au démarrage
     suivant à partir du graphe.
   - Son **mot de passe** aléatoire est écrit avec le nom dans `.admin-initial-password`.
     Récupérez-le, connectez-vous, changez-le : ce fichier est alors supprimé.
   - Les deux fichiers ne sont lisibles que par le propriétaire et sont ignorés par Git. Un graphe
     qui a déjà un administrateur (l'ancien `admin`) le garde : aucun nouveau n'est créé.
2. **Clé de signature `BOS_TOKEN_SECRET`** : si elle est vide, l'API la génère au premier
   démarrage et l'écrit dans `.env`. **Sauvegardez-la hors du graphe** : sans elle, les données
   chiffrées du graphe sont perdues. Démarrez un seul processus pour cette étape.
3. **Enregistrer la plateforme dans Auth** :
   1. dans Auth, créez la plateforme : Auth affiche son *client ID* et, une seule fois, son
      *client secret* ;
   2. dans l'administration du BOS, paramètres de la plateforme d'authentification, saisissez
      l'URL d'Auth (HTTPS), le *client ID* et le *client secret*, puis **Register**. Le BOS vérifie le secret auprès
      d'Auth et le stocke chiffré (AES-256-GCM) ; il ne le renvoie jamais au navigateur ;
   3. synchronisez avec Auth.
4. **Droits des profils** : un profil lit les contextes qui lui sont donnés et **ne modifie que
   ceux marqués modifiables**, aucun par défaut. Voir
   [Droit d'écriture par contexte](#droit-décriture-par-contexte-audit-7142).

## Mise en production

À vérifier avant d'ouvrir l'accès (`npm run check:env` en signale une partie) :

- [ ] HTTPS partout : portail, API BOS, URL d'Auth enregistrée.
- [ ] `AUTH_COOKIE_SECURE=true`, `AUTH_COOKIE_SAME_SITE=lax` (ou `strict`).
- [ ] `CORS_ALLOWED_ORIGINS` limité aux URL exactes du portail et des interfaces.
- [ ] `BOS_ALLOW_HTTP_LOOPBACK_AUTH=false`.
- [ ] `LOG_BODY` désactivé, `HUB_LEGACY_GET_AUTH_ROUTES=false`, pas de `NODE_TLS_REJECT_UNAUTHORIZED=0`.
- [ ] `BOS_TOKEN_SECRET` sauvegardée hors du graphe, identique pour tous les processus d'un même graphe.
- [ ] Nom de l'administrateur noté (`.admin-username`), son mot de passe changé (`.admin-initial-password` n'existe plus).
- [ ] Profils : contextes modifiables attribués (`npm run grant:write-access`).

## Mise à jour d'une installation existante

```bash
git pull
spinalcom-utils i
npm run check:env          # signale les variables nouvelles ou devenues invalides
npm run build
pm2 restart ecosystem.config.js
```

Étapes propres aux versions récentes, à faire **une fois** :

| Depuis | À faire |
|---|---|
| Droit d'écriture par contexte (audit 7.1.4.2) | `npm run grant:write-access` pour rendre l'écriture aux profils qui créent ou modifient des objets, sinon ils reçoivent `401` à chaque écriture. |
| Clé `BOS_TOKEN_SECRET` | Arrêtez les anciens processus et démarrez **un seul** processus mis à jour par graphe : il chiffre l'ancienne clé de signature et la retire du graphe. Si le graphe contient un secret client chiffré avec `BOS_AUTH_SECRET_KEY`, fournissez cette ancienne valeur pendant la migration, puis retirez-la. |
| BOS enregistré sans secret client enregistré | Dans Auth, ouvrez la plateforme existante (même *client ID*), **Rotate client secret** ; dans le BOS, **Configure client secret** avec la nouvelle valeur (pas **Register**), puis synchronisez. `AUTH_CLIENT_SECRET` n'est plus lu. |
| Jetons `AuthPlatform` | Mettre à jour Auth et l'API BOS ensemble : l'ancien jeton permanent `TokenAdminBos` est refusé. |
| Contrôles ajoutés le 22/12/2026 | Un profil sans aucun contexte modifiable reçoit `401` sur toute écriture ; un `staticId` ou un nom de contexte est contrôlé comme un `dynamicId`. Réservés à l'administrateur : `/monitoring`, `update-server`, `createSession`, `snapshot/nodes`, l'affectation des organes d'analyse. Mettre Auth à jour en même temps : `/callback` répond `410`. |
| Routes de compte du hub en POST | Les applications web servies par le hub qui appellent encore `/get_user_id?u=&p=` doivent passer au connecteur 2.5.30. Pendant la migration seulement : `HUB_LEGACY_GET_AUTH_ROUTES=true`. |

## Dépannage

| Symptôme | Cause probable |
|---|---|
| L'API s'arrête au démarrage en nommant une variable | `.env` invalide : corrigez-la, ou `npm run setup:env`. `ENV_CHECK=warn` démarre quand même (urgence seulement). |
| Boucle de connexion entre le portail et l'API | `AUTH_COOKIE_NAME` ou `AUTH_COOKIE_DOMAIN` différent entre les deux `.env` : `npm run check:env -- --with ../spinal-apps-portail-bos`. |
| `401` sur toute création ou modification, lecture correcte | Le profil n'a pas le droit d'écriture sur ce contexte : `npm run grant:write-access`. |
| `401` sur un objet que le profil devrait voir | L'objet n'appartient à aucun contexte du profil (les notes, attributs et séries temporelles suivent l'objet qui les porte). |
| `403 PASSWORD_CHANGE_REQUIRED` | Le compte doit changer son mot de passe ; seules `/api/v1/session`, `/session/logout` et `/update_user_password` répondent. |
| `410 Gone` sur `/get_user_id`, `/get_change_user_password`… | Routes GET avec mot de passe dans l'URL, retirées : utiliser les routes POST `/api/...` (connecteur 2.5.30). |
| Le hub redémarre quand Auth se connecte | Voir le README d'Auth, `npm run repair:token-list`. |

## Référence

### Authentification des requêtes

Le jeton est accepté dans l'en-tête `Authorization`, le cookie de session, l'en-tête
`x-access-token` ou le corps ; **jamais dans l'URL** (`?token=`). Les clients websocket le passent
dans `auth.token` (ou s'appuient sur le cookie).

Un compte marqué `mustChangePassword` reçoit `403 PASSWORD_CHANGE_REQUIRED` partout sauf
`/api/v1/session`, `/api/v1/session/logout` et `/api/v1/update_user_password`. Après le
changement, l'API tente de remplacer la session par un nouveau jeton du même compte, transmis au
navigateur uniquement dans le cookie HttpOnly. Si `sessionRenewed` vaut `false`, l'utilisateur
doit se reconnecter.

### Cookie de session

`AUTH_COOKIE_NAME` accepte lettres, chiffres, `_` et `-`. Un nom différent par projet évite qu'une
session d'un projet écrase celle d'un autre. L'API et le portail doivent utiliser le même nom et le
même domaine. Un cookie limité à `spinalcom.com` est tout de même envoyé à tous les hôtes
`*.spinalcom.com` : une isolation complète demande un domaine parent distinct par projet.

| Portail | API BOS |
|---|---|
| `AUTH_COOKIE_NAME` | `AUTH_COOKIE_NAME` (même valeur) |
| `AUTH_COOKIE_DOMAIN` | `AUTH_COOKIE_DOMAIN` (même valeur) |
| `SPINAL_API_URL` | son URL publique |
| son URL publique | dans `CORS_ALLOWED_ORIGINS` |

### Clé de signature et secret de la plateforme Auth

`BOS_TOKEN_SECRET` (`openssl rand -base64 32`) est la racine dont le BOS dérive la clé de
signature de ses jetons et la clé de chiffrement du graphe. Elle doit rester stable, identique pour
tous les processus d'un même graphe, et ne doit pas être partagée avec Auth. La changer impose de
migrer les données chiffrées et invalide les sessions. Pour un déploiement multi-hôtes ou en
lecture seule, générez-la une fois et injectez-la depuis votre gestionnaire de secrets.

Les jetons locaux émis avant la migration restent valides tant qu'ils sont enregistrés dans le
graphe, jusqu'à leur expiration ou 24 heures après la migration (le plus tôt des deux).

Le BOS renouvelle son jeton de plateforme juste avant son expiration, ou quand Auth le refuse
(connexion, synchronisation, vérification, révocation), en relançant la requête une fois au plus.
Sans secret client enregistré, il ne peut qu'échanger l'ancien jeton pendant le délai de grâce
d'Auth.

Pour la synchronisation et la configuration de connexion, Auth envoie au BOS un jeton
`AuthPlatform` valable 60 secondes, limité à la plateforme destinataire et à une opération ; le BOS
le valide auprès de son Auth enregistré.

Une plateforme déjà enregistrée sur `http://localhost`, `http://127.0.0.1` ou `http://[::1]` peut
récupérer son secret en HTTP local (`BOS_ALLOW_HTTP_LOOPBACK_AUTH`, activé par défaut, à mettre à
`false` en production). Les nouveaux enregistrements exigent HTTPS.

### Droit d'écriture par contexte (audit 7.1.4.2)

Un profil lit les contextes qui lui sont donnés et **ne modifie que ceux listés comme modifiables**,
aucun par défaut ; le profil admin modifie tout. Créer, modifier, déplacer, lier ou supprimer un
objet via `/api/v1` et `/api/v2` exige le droit d'écriture sur chaque objet chargé par la requête.

- Une requête est une écriture sauf si c'est un `GET` ou une route de `READ_ONLY_ROUTES`
  (`src/security/writeAccess.ts`, les routes `POST` qui ne font que lire). Une nouvelle route
  `POST` est donc refusée aux profils en lecture seule tant qu'elle n'y est pas déclarée.
- API des profils : `writableContextIds` (création et mise à jour), `unauthorizeWriteContextIds`
  (mise à jour). Chaque contexte d'une réponse de profil porte `writable: true|false`.

```bash
npm run grant:write-access                                                # ce que chaque profil lit et modifie
npm run grant:write-access -- --profile "Technicien" --contexts "Tickets"           # ce qui changerait
npm run grant:write-access -- --profile "Technicien" --contexts "Tickets" --apply
npm run grant:write-access -- --profile "Technicien" --contexts "Tickets" --revoke --apply
npm run grant:write-access -- --all-profiles --contexts all --apply                 # comportement d'avant pour tous
```

### Routes de compte du hub

Les routes de compte du hub ne sont relayées qu'en POST, identifiants dans le corps (JSON ou
form-urlencoded) : `/api/user_id`, `/api/admin_id`, `/api/new_account`,
`/api/change_user_password`, `/api/delete_account`, `/api/change_user_password_by_admin`,
`/api/delete_account_by_admin`, `/api/change_account_rights_by_admin`. Champs : `username`,
`password`, `oldPassword`, `newPassword`, `userId`, `targetUsername`, `adminId`, `adminPassword`,
`rights`.

Les anciennes routes GET (`/get_user_id?u=&p=`…) mettaient le mot de passe dans l'URL (audit
7.7.4.5) : elles répondent `410 Gone` en nommant la route POST à utiliser.
`HUB_LEGACY_GET_AUTH_ROUTES=true` les relaie de nouveau, le temps d'une migration seulement.

Après `HUB_AUTH_MAX_ATTEMPTS` (10) mots de passe refusés pour un même appelant et un même compte,
ces routes répondent `429` pendant `HUB_AUTH_LOCKOUT_MS` (15 min). Compteurs en mémoire, par processus.

`GET /api/v1/createSession` ouvre une session avec le compte de service, sans les limites du profil :
elle est réservée à l'administrateur, sauf avec `HUB_SESSION_FOR_ALL_PROFILES=true`.

### Plusieurs instances et tâche de démarrage

`PM2_INSTANCES` (`2`, `max`…) fixe le nombre d'instances. Après un `pm2 scale <nom> <n>`, mettez
aussi `PM2_INSTANCES` à jour dans `.env`.

Avec `RUN_STARTUP_TASK=1` (implémentée dans `spinal-organ-api-server`) :

- une instance seule écoute tout de suite, recharge l'instantané des nœuds, lance la tâche de
  démarrage en arrière-plan puis écrit un nouvel instantané (`snapshots/nodes.json`) ;
- avec plusieurs instances, les `FAST_START_INSTANCES` premières (1 par défaut) écoutent tout de
  suite et chargent seulement l'instantané ; les autres lancent la tâche puis écoutent, et l'une
  d'elles écrit l'instantané. `SNAPSHOT_AFTER_PRELOAD=0` désactive cet instantané.

Sans PM2 (Docker), mettez `STARTUP_ROLE=fast` ou `STARTUP_ROLE=preload` sur chaque service et
partagez le dossier `snapshots/` (volume).

### Contrôle du `.env`

Au démarrage, l'API vérifie son `.env` avant tout le reste et s'arrête en nommant chaque variable
fausse (identifiants hub ou valeurs du modèle, ports, origines CORS, SameSite, certificats en
HTTPS). Les réglages risqués en production sont seulement signalés (`BOS_ALLOW_HTTP_LOOPBACK_AUTH`,
`LOG_BODY`, `HUB_LEGACY_GET_AUTH_ROUTES`, `NODE_TLS_REJECT_UNAUTHORIZED=0`).

`npm run setup:env` n'écrit jamais `BOS_TOKEN_SECRET`. Pour une installation scriptée :

```bash
npm run setup:env -- --answers bos.json --yes
```

### Commandes

| Commande | Rôle |
|---|---|
| `npm run setup:env` / `npm run check:env` | créer ou vérifier le `.env` |
| `npm run build` | routes et documentation (tsoa), puis compilation dans `dist/` |
| `npm run start` | compile puis démarre `dist/index.js` |
| `npm run dev` | développement avec rechargement (nodemon) |
| `npm run grant:write-access` | droits d'écriture des profils (après `npm run build`) |
| `node --test test/*.test.js` | tests (`api-auth.test.js` demande une API démarrée) |
