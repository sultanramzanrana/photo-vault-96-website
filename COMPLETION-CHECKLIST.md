# Photo Vault 96 completion checklist

Order follows PRODUCTION-READINESS.md gates. Done only after tests pass.

- [ ] 5. Real MSR 4096 authorization — blocker: real MSR service/device proof not wired; do not fake.
- [ ] 6. Google Drive OAuth client + real round trip — try connected route only; identity step = exact blocker.
- [x] 7. Native platform spike decision (existing Expo route evidence, free build) — scaffold only if proven.
- [x] 8. Recovery prototype: phrase-derived key wraps vault key, no plaintext stored; wrong phrase fails.
- [x] 9. Chunked .pv96 v2 (v1 readable), resumable Drive upload API, offline queue, token-expiry handling, sync conflict rule.
- [x] 10. Family roles/permissions local model + hash-chained audit log.
- [ ] 11. Face/CLIP search — design only, on-device; no fake implementation.
- [x] 12. Security self-audit + fixes (independent audit remains pending).
- [ ] 13. Sultan phone test — blocker: only Sultan can confirm.
- [x] 14. Privacy policy, terms, support route docs/pages (store listing needs store approval/payment decision).
- [x] Sync public repo, push, verify CI, update exact gate counts.
