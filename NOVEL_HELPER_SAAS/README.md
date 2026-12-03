# Novel Helper SaaS (Laravel Cloud)

The Novel Helper 3.1.0 editor, delivered behind a Laravel portal.
- Login is by email and password.
- Only Premium accounts can open the editor, and the server decides who is Premium.
- Payment is by manual bank transfer, and real money is **off by default**.
- Admin and Owner work in a single panel.
- Manuscripts stay on the device (IndexedDB) and are never sent to the server.

Status: CODE_READY · ARTIFACT_READY · STAGING_VERIFIED: NOT_RUN · PAID_LAUNCH: **HOLD**

| Read this | For |
|---|---|
| `docs/LAPORAN_EKSEKUSI.md` | What was built, test results, environment limits, open decisions D01–D06 |
| `docs/MATRIKS_UJI_HASIL.csv` | The 46 acceptance scenarios with status, command, time, commit, evidence |
| `docs/STATUS_TEMUAN_NHSA.csv` | Status of findings NHSA-01..23 |
| `docs/PANDUAN_OPERATOR.md` | /admin, Owner bootstrap, payments, suspend/hard delete, recovery |
| `docs/PANDUAN_DEPLOY_LARAVEL_CLOUD.md` | Build, deploy, rollback, env variables |
| `docs/DIFF_STUDIO_VS_BASELINE_3.1.0.patch` | Every change to the Novel Helper source |

## Local quick start

```bash
composer install
cp .env.example .env && php artisan key:generate
touch database/database.sqlite && php artisan migrate
cd studio-source && npm ci && npm run build && cd ..
php artisan studio:install
php artisan owner:bootstrap you@example.test
php artisan serve
```

## Tests

```bash
php artisan test                                   # 60 PHP tests (SQLite); CI runs them on MySQL 8.4
cd studio-source && npm run typecheck && npm test  # editor unit tests
cd tests/Browser && npm ci && npx playwright test  # browser journey on the real app
```
