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

Validator checks manifest paths and seed Project structural invariants. It is
not a product test suite.

The export fixtures include normalized entry-set contracts for the Markdown bundle
and Obsidian vault. The trace set also locks the Notes, companion CLI,
icon-network, widget-platform, zen, and undo behaviors represented by the corpus.
