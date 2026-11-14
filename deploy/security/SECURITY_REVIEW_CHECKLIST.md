# M7 Security Review Checklist (FHR-065)

## Scope
Clinical API, Document Service, Web PWA, deployment config, backups, access model, and data handling. Perform in target-like environment with auth enforced for production claims.

## Checks
- [ ] **AuthN/session:** strong auth enabled (not AUTH_DISABLED), session lifecycle/revocation, brute-force/rate limiting/throttling, MFA posture as applicable.
- [ ] **AuthZ/IDOR:** family/patient scoping enforced server-side on all read/write/search/timeline/download endpoints; negative tests for cross-patient and cross-family access.
- [ ] **CSRF/XSS/Injection:** input validation/encoding, parameterized queries/ORM safety, CSP/headers as applicable, no unsafe HTML rendering of untrusted content.
- [ ] **SSRF:** outbound requests restricted/validated (document/clinical service URLs, webhooks/fetches if any).
- [ ] **Upload abuse:** MIME/signature/size limits, safe storage paths, no active content execution, malware-scan hook behavior, path traversal protections.
- [ ] **Secrets/config:** no secrets in repo/logs, env handling, secret rotation process, least-privilege DB/service credentials.
- [ ] **Transport/network:** private access only (VPN), TLS/HTTPS in target, no public DB/internal ports.
- [ ] **Data protection:** encryption at rest (host/backup), backup encryption/off-host, restore tested, audit logging without sensitive leakage.
- [ ] **Dependencies:** vulnerability scan and patch status (npm audit/SCA), base image updates.
- [ ] **Clinical integrity:** provenance/labels, immutability/versioning of originals, correction history.

## Evidence
Record commands, environments, configs tested, findings, severity, remediation, and retest results.
