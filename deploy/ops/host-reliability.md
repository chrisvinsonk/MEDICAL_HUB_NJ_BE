# Host Reliability (FHR-066)

Target: private Mac host (initial). Validate on actual host before relying on it.

## Power and restart behavior
- **Prevent sleep on power:** configure macOS Energy settings (`pmset`) so host does not sleep during service windows; consider UPS for power-loss resilience.
- **Auto-start containers:** Docker Desktop/start-at-login as appropriate + compose services use `restart: unless-stopped`.
- **Boot recovery test:** after reboot, confirm Docker, volumes, and all services come up and pass health checks (`scripts/health_check.sh`).

## Storage and alerts
- Monitor disk usage for DB volume, document storage, and backup destinations (`scripts/disk_check.sh`, schedule via cron/launchd).
- Configure low-storage alerts/notifications (local script + notification channel) and act before backup/upload failures.

## Network
- Use reliable private network/VPN path; avoid router port forwarding/public exposure.
- Document Wi-Fi/power constraints and preferred wired/UPS setup where possible.

## Included examples
- `ops/com.medicalhub.stack.plist` — launchd example to start compose stack at login/boot (adjust paths).
- `ops/com.medicalhub.diskcheck.plist` — scheduled disk check example.
- `ops/systemd-medical-hub.service` — Linux/systemd reference.

## Evidence to collect (target environment)
- Host restart/reboot brings stack healthy automatically.
- Low-disk condition triggers visible alert.
- Service failure/restart behavior observed and logged.
