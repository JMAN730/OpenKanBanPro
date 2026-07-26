# Compatibility corpus (prototype)

Throwaway seed pack answering *Build a clean-room compatibility corpus*.
Design catalog: [`../compatibility-corpus.md`](../compatibility-corpus.md).

## Run

```bash
node outputs/compatibility-corpus/tools/validate-fixtures.mjs
```

```bash
npm run corpus:validate
```

Validator checks MANIFEST paths exist and seed Projects satisfy structural invariants from the format spec. Not a product test suite.

The export fixtures include normalized entry-set contracts for the Markdown bundle
and Obsidian vault. The trace set also locks the resolved Notes, companion CLI,
icon-network, widget-platform, zen, and undo decisions from
[`../inventory-gap-resolution.md`](../inventory-gap-resolution.md).
