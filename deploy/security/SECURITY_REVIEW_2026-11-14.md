# Security Review & Penetration-Style Test Evidence (Workspace) — 2026-11-14

## Scope and environment
- Workspace/local dev services (macOS): Clinical API `127.0.0.1:3333`, Document Service `localhost:3334`, FE `localhost:5173`, Postgres Docker `localhost:55432`.
- Runtime posture during reviewed local runs: **`AUTH_DISABLED=true`** (owner directive for build/run now). Enforcement-capable authz paths exist and have prior integration coverage, but **production-grade enforced authentication/session controls are not active in this runtime**.
- This is **not** a substitute for an independent penetration test or target-environment security certification.

## Verification performed (evidence)
- **Automated builds/tests/contracts:** BE integration tests **17/17 PASS** (includes grant/access and timeline/search scoping cases in m2-m6 suites), BE build/contract PASS, document-service integration **4/4 PASS**, FE build PASS, canonical contracts PASS (2026-11-14 evidence in `PROJECT_STATE.md`).
- **Config/code inspection (targeted):**
  - Parameterized SQL usage via `pg` query params observed in routes/models sampled; request-scoped family/patient access checks and grant enforcement present in key clinical/document flows.
  - Document service enforces upload/storage handling, checksum/version metadata, signed download/range support, malware-scan hook modes, and context/auth middleware paths (integration-tested in dev mode).
  - Deployment scaffold defaults to private bind host (`127.0.0.1`) and no public DB exposure in compose; secrets templated via env examples.
- **Negative/access tests:** prior and current integration suites include unauthorized/forbidden scenarios (e.g. outsider access denied in timeline/search tests). Full enforced-auth/session-negative matrix in target environment still required.

## Findings / risks (open)
| Severity | Finding | Status | Notes |
|---|---|---|---|
| High (environmental) | Authentication disabled in current dev/runtime posture (`AUTH_DISABLED=true`) | **Open for production/real records** | Must enable/integrate real auth, session management, and service-to-service validation before any real family records. |
| Medium | No target-environment penetration test / SCA/dependency audit evidence captured in this workspace run | **Open** | Run authenticated DAST/pentest, dependency scanning (`npm audit`/SCA), container/image scanning in CI/target context. |
| Medium | TLS/ingress hardening, rate limiting/bruteforce protections, CSRF/CSP/header hardening not fully validated end-to-end in target deployment | **Open** | Validate behind private VPN/TLS reverse proxy with enforced auth and security headers/policies. |
| Low/Info | Restore/DR and backup encryption/off-host controls not fully production-validated | **Open** | M7 backup/restore gates remain pending (see FHR-062/063/064). |

## Conclusion
- **No unresolved critical/high findings identified in the limited local automated/code-inspection scope**, but **critical production gate conditions remain unmet** (enforced auth in target runtime, full pentest/SCA, TLS/private-ingress validation, complete backup/restore/DR evidence). Therefore FHR-065 cannot be marked fully complete/passed for release from this workspace evidence alone.

## Recommended next actions
1. Enable and test enforced authN/authZ in target-like environment; expand negative IDOR/session tests.
2. Run dependency and container vulnerability scans; remediate findings.
3. Execute authenticated penetration-style testing (IDOR, CSRF, XSS, injection, SSRF, upload abuse, brute force/session theft) and retain reports.
4. Validate TLS/VPN-only access, security headers, logging/monitoring, and incident/revocation procedures.
