# Interaction traces

Each file is NDJSON. One object per line.

## Schema

```json
{
  "t": 1,
  "action": "ticket.create",
  "args": {},
  "expect": {
    "status": "ok",
    "observable": {}
  }
}
```

| Field | Meaning |
|---|---|
| `t` | Monotonic step index |
| `action` | Black-box verb (product surface / IPC-visible), not recovered internals |
| `args` | Inputs for the step |
| `expect.status` | `ok`, `rejected`, `conflict`, or `secure-divergence` |
| `expect.observable` | Assertions a harness can check on Project files or UI state |

Expectation kinds align with MANIFEST: `compat` traces use `ok`/`rejected`/`conflict`; Security Divergence traces use `secure-divergence` where the hardened product must differ from reference weakness.
An `out` manifest entry uses `rejected` to prove that a deliberately absent
capability cannot be reached.
