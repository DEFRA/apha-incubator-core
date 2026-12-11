# apha-incubator-core

Developer toolkit for running the APHA Risk Insights microservices together locally.

It clones the service repos, keeps them up to date, and runs them all together.
Services share one docker network (`apha-risk`) and one AWS emulator (floci).
Every other piece of infrastructure, like a database or cache, belongs to a
single service.

| Service                                                                              | URL                                     |
| ------------------------------------------------------------------------------------ | --------------------------------------- |
| [apha-risk-insights-frontend](https://github.com/DEFRA/apha-risk-insights-frontend) | http://localhost:3000                   |
| [apha-risk-insights-backend](https://github.com/DEFRA/apha-risk-insights-backend)   | http://localhost:3001 (docs at `/documentation`) |
| [apha-insights-ingestion](https://github.com/DEFRA/apha-insights-ingestion)         | http://localhost:3002                   |
| [apha-insights-backoffice](https://github.com/DEFRA/apha-insights-backoffice)       | http://localhost:3003                   |

| Infrastructure                       | Address from your machine | Owned by   |
| ------------------------------------ | ------------------------- | ---------- |
| `apha-risk-insights-backend-mongodb` | mongodb://localhost:27017 | backend    |
| `apha-insights-ingestion-mongodb`    | mongodb://localhost:27018 | ingestion  |
| `apha-risk-insights-frontend-redis`  | localhost:6379            | frontend   |
| `apha-insights-backoffice-redis`     | localhost:6380            | backoffice |
| `floci` (AWS emulator)               | http://localhost:4566     | shared     |

The backoffice listens on 3000 when run from its own repo. Here it is moved to
3003, because the frontend already uses 3000.

## Prerequisites

- [Docker Desktop](https://docs.docker.com/get-docker/) with compose v2
- git, with SSH access to GitHub (or set `GIT_PROTOCOL=https` in `.env`)
- Node and npm, version in `.nvmrc` (run `nvm use`). npm only runs the toolkit
  scripts: service dependencies are installed inside the docker images

## Getting started

```bash
git clone git@github.com:DEFRA/apha-incubator-core.git
cd apha-incubator-core
npm run setup
npm start
```

Services are cloned next to this repo by default:

```
repos/
├── apha-incubator-core/
├── apha-insights-backoffice/
├── apha-insights-ingestion/
├── apha-risk-insights-backend/
└── apha-risk-insights-frontend/
```

Change this with `SERVICES_DIR` in `.env` (see `.env.example`).

## Commands

Run `npm run` to list commands. Each one runs a script in `./scripts`. Pass extra
arguments after `--`, e.g. `npm run logs -- apha-risk-insights-backend`. Every
script supports `--help`, e.g. `npm start -- --help`.

| Command                    | What it does                                                                   |
| -------------------------- | ------------------------------------------------------------------------------ |
| `npm run setup`            | Checks prerequisites, clones every service, builds images                      |
| `npm run update`           | Pulls `main` for every service, then rebuilds images                           |
| `npm run update:no-build`  | Pulls `main` for every service without rebuilding                              |
| `npm start`                | Starts everything and waits for each `/health` to respond                      |
| `npm run start:build`      | Rebuilds images, then starts everything                                        |
| `npm run start:logs`       | Starts everything, then follows logs                                           |
| `npm run start:debug`      | Starts node with `--inspect-brk`. Attach to 9229 (backend), 9230 (frontend), 9231 (ingestion) or 9232 (backoffice) |
| `npm run start:ci`         | Starts production images built from each checkout, with no source mounted. This is what CI runs |
| `npm run stop`             | Stops everything                                                               |
| `npm run stop:clean`       | Stops everything and deletes volumes (wipes local MongoDB and floci data)      |
| `npm run restart`          | Stops then starts everything                                                   |
| `npm run seed [-- options]` | Loads sample data: the real WAHIS fixtures and their transform, then six months of synthetic data. `--synthetic-only` skips the real part (see [Sample data](#sample-data)) |
| `npm run seed:clear`       | Removes the synthetic data, and nothing else                                   |
| `npm run status`           | Branch, uncommitted changes and ahead/behind for each repo, plus running containers |
| `npm run logs [-- service...]` | Follows logs for every service, or the ones named                          |
| `npm test [-- service...]` | Runs each service's dockerised tests (same as its `npm run docker:test`)       |

`update` only pulls repos that are on `main` with no uncommitted changes. Other
repos are fetched and left alone, so it never touches work in progress. If a
repo is on another branch, its local `main` is still fast-forwarded, ready for
when you switch back.

Source code is mounted into the containers, so edits to `src/` reload
automatically. After changing a service's `package.json`, rebuild with
`npm run start:build`.

## How it works

`compose.yaml` extends each service from its own repo's `compose.yaml`, so each
service keeps owning its image, mounts and environment.

### Networks

```
                              apha-risk (shared)
   ┌───────────────────┬───────────────────┬───────────────────┬─────────────┐
   │                   │                   │                   │             │
 backend            frontend            ingestion           backoffice     floci
   │                   │                   │                   │
   │ backend-internal  │ frontend-internal │ ingestion-internal│ backoffice-internal
   │                   │                   │                   │
 backend-mongodb    frontend-redis      ingestion-mongodb   backoffice-redis
 (alias: mongodb)   (alias: redis)      (alias: mongodb)    (alias: redis)
```

- **`apha-risk` is shared.** Only the services and floci join it, so services
  can call each other by name, e.g. `http://apha-risk-insights-backend:3001`.
- **Each service has a private network** (`<service>-internal`) for the
  infrastructure it owns. Containers are named for their service, e.g. `backend-mongo-1` and `frontend-redis-1`, and on
  that private network only they also answer to the hostname the service
  already uses (`mongodb`, `redis`). Service code and config don't change, two
  services can each own a `mongodb` without clashing, and no service can reach
  another's database.
- **Volumes are named after their owner** too, e.g.
  `apha-risk-insights-backend-mongodb-data`.

### floci

Each service repo defines its own floci, so running two service stacks side by
side gives two containers answering to `floci` on the same network. Here there
is one, and `compose/floci/start.d/00-run-service-scripts.sh` runs every
service's floci init scripts against it. `AWS_ENDPOINT_URL` points at
`http://floci:4566`, which containers can reach, rather than `localhost`.

floci keeps its data between restarts, in the `floci-data` volume. Init scripts
run on every start, so they must cope with their resources already existing
(e.g. check with `aws s3api head-bucket` before `aws s3 mb`). A script that
fails is reported in `npm run logs -- floci` and the rest still run.
`npm run stop:clean` wipes the volume.

### Sample data

`npm start` leaves the stores empty. `npm run seed` fills them, in two parts:

1. **A real sample.** It uploads the ingestion service's WAHIS fixtures to
   `s3://apha-insights-ingestion-local/raw/wahis/`, using that service's own
   seed script, then runs its WAHIS transform, which writes one record per
   outbreak under `transformed/wahis-outbreak/`. `--limit 5` and `--dry-run`
   go to the transform.
2. **Synthetic data.** Six months of made-up risk assessments into the
   backend's MongoDB, and WAHIS events into the ingestion bucket. Every
   synthetic record is marked as synthetic, and `npm run seed:clear` removes
   those records and nothing else. See
   [docs/synthetic-data.md](./docs/synthetic-data.md) for what exists, how it
   is marked, and the layout every service follows.

`npm run seed -- --synthetic-only` skips the real sample, for demos and user
research where nobody should mistake made-up data for real. On a stack that
was seeded before, start from nothing first.

Every step skips or replaces work that is already done, so `seed` is safe to
rerun. To start again from nothing:
`npm run stop:clean && npm start && npm run seed`.

`npm start` and `npm run start:ci` refuse to start if a service is already
running from its own repo (for example via `npm run docker:up`), because its
containers would clash on the shared network. Stop that stack first with
`npm run docker:stop` in the service repo.

### CI

`compose.ci.yaml` layers on `compose.yaml` to run each service's `production`
image, built from whatever is checked out in its repo, with no source mounted
and `NODE_ENV=production`. `npm run start:ci` uses it, so you can reproduce a CI
run locally. Afterwards, `npm start` goes back to the dev images.

Building every service takes a few minutes, mostly installing npm dependencies.
`--published` skips that for services you aren't changing: it pulls the image
CDP published from their `main` branch, `defradigital/<service>:latest` on
Docker Hub, and builds only the rest.

```sh
# Build the backend from your checkout, pull everything else
npm run start:ci -- --published=apha-risk-insights-frontend,apha-insights-ingestion,apha-insights-backoffice

# Pull everything
npm run start:ci -- --published=all
```

The published images are built for amd64, so on Apple Silicon Docker runs them
under emulation. They work, just more slowly.

The journey tests in
[apha-risk-insights-e2e-tests](https://github.com/DEFRA/apha-risk-insights-e2e-tests)
use it in GitHub Actions: its `run-journey-tests` action checks out this repo and
every service side by side, starts them with `./scripts/start-ci.sh`, then
runs the suite. Which services it builds and which it pulls with `--published`
is described in
[its README](https://github.com/DEFRA/apha-risk-insights-e2e-tests#running-on-github).
Each service's pull request workflow calls that action, and so does this
repo's, so a change here is tested against every service before it merges.

## Adding a service

1. Add it to `SERVICES` in `scripts/lib.sh`
2. Add it and its infrastructure to `compose.yaml`, following the existing
   services. For a new backend with its own MongoDB:

   ```yaml
   apha-risk-insights-reports:
     extends:
       file: ${SERVICES_DIR:-..}/apha-risk-insights-reports/compose.yaml
       service: apha-risk-insights-reports
     links: !reset []
     depends_on: !override
       floci:
         condition: service_healthy
       apha-risk-insights-reports-mongodb:
         condition: service_healthy
     environment:
       <<: *aws-local
     networks:
       - apha-risk
       - apha-risk-insights-reports
     ports:
       - '3004:3004'
       - '127.0.0.1:9233:9229'

   apha-risk-insights-reports-mongodb:
     extends:
       file: ${SERVICES_DIR:-..}/apha-risk-insights-reports/compose.yaml
       service: mongodb
     volumes:
       - apha-risk-insights-reports-mongodb-data:/data
     networks: !override
       apha-risk-insights-reports:
         aliases: [mongodb]
     ports:
       - '27019:27017'
   ```

   Then add the volume and network:

   ```yaml
   volumes:
     apha-risk-insights-reports-mongodb-data:

   networks:
     apha-risk-insights-reports:
       name: apha-risk-insights-reports-internal
   ```

   Every host port must be unique: the next app port is `3004`, the next debug
   port `9233`, the next MongoDB `27019`, the next Redis `6381`, and so on (the
   ports in use are the `ports:` entries in `compose.yaml`).
3. If it has floci init scripts, mount its `compose/floci/start.d` into floci
   under `/etc/floci/init/services/<service>`
4. Add a health check to `wait_for_services` in `scripts/lib.sh` and rows to
   the tables above
