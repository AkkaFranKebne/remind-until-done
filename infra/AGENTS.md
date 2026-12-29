# AGENTS.md: infra/ (Terraform)

Also read the root [`AGENTS.md`](../AGENTS.md) and [`README.md`](README.md) (setup steps).

## Commands
Run in `infra/`. Needs `gcloud auth application-default login`.

| Task | Command |
|---|---|
| Format + validate | `terraform fmt -check -recursive && terraform validate` |
| Switch environment | `terraform init -reconfigure -backend-config="bucket=rud-tfstate-<env>" -backend-config="prefix=rud"` |
| Dry run | `terraform plan -var-file=envs/<env>.tfvars -var-file=envs/<env>.local.tfvars -out=<env>.tfplan` (the local file is git-ignored: the alert email and billing account, see `envs/local.tfvars.example`) |
| Apply (dev only, see below) | `terraform apply <env>.tfplan` |

## Rules
- Check resources and arguments with the `terraform` MCP server (current Registry docs) before writing them; our pinned provider version is in `versions.tf`, so read the docs for that major version.
- One root module, one state per environment. Settings per environment: `envs/dev.tfvars`, `envs/prod.tfvars`.
- Always change **dev first**, check it, then prepare prod.
- **Prod: never apply.** Save a plan file and give the owner the exact `terraform apply` command.
- Show the plan summary (`N to add, N to change, N to destroy`) before applying. Explain every "destroy" or "must be replaced".
- After an apply, run `plan` again and expect "No changes".
- Secret **values** never go into Terraform (code or state). `secrets.tf` creates empty secrets; values are added with `gcloud secrets versions add`.
- Least privilege: give each service account only the roles it uses. Explain every new role in a comment.
- Terraform never manages the Cloud Run image (`ignore_changes`). CI deploys images.
- **Plan Cloud Run only after `deploy.yml` has finished** (`gh run list --workflow deploy.yml`), and plan again if a deploy ran after the plan. A saved plan keeps the image it read: `ignore_changes` only stops Terraform from proposing an image change, not from sending the old one back. On 2026-12-28 a dev plan saved during a deploy put the previous code back for 2 minutes when applied. After an apply, check the new revision runs the latest image.
- Cloud Run bills per request: `cpu_idle = true` in `cloud_run.tf`. Keep it whenever `resources` is set: without it, setting `limits` switches to billing the whole time an instance is up, which the uptime check makes all day (2026-11-12). It also means the API must not work outside a request (no background goroutines after the answer): its CPU is throttled then.
- Personal values (an email, the billing account id) go in `envs/<env>.local.tfvars`, never in a committed file.
- Monitoring (`monitoring.tf`, design doc 7.6): alerts mail `var.alert_email`. Log-based alerts match our app's stdout logs (`local.app_logs`), not Cloud Run's request log, which marks every 5xx as ERROR. A new alert gets a `documentation` block that says where to look. The uptime check stays every 5 minutes: it keeps an instance warm most of the time, so new instances (each pings the database once at start) rarely wake Neon. Variables with personal values are `sensitive`, and the budget counts spending before credits (`EXCLUDE_ALL_CREDITS`), so trial credit can't hide a spike. The budget is in SEK, the billing account's currency, through the `google.quota` provider alias (also used by the browser key in `firebase.tf`: both APIs need a quota project with your own login).

## Never
- Never commit `*.tfstate`, `*.tfplan` or `.terraform/` (already in `.gitignore`).
- Never widen the Workload Identity condition in `wif.tf` (only `deploy.yml` on `main`, matching environment).
- Never grant `roles/owner`, `roles/editor` or IAM admin roles, or a ready-made `roles/aiplatform.*` role, to a service account. Google's default compute account gets Editor automatically; `service_accounts.tf` takes it away (`google_project_iam_member_remove`).
