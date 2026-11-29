# inventory module

Devices, device events, stock adjustments, stock verification. The only module that changes device status.

- **Owns tables:** devices, device_imeis, device_events, stock_adjustments, stock_verifications, stock_verification_scans
- **Design:** docs/08-lld.md (§1.3, §4)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
