# Open Kanban

Local-first desktop kanban. Your board lives in a folder of Markdown and JSON files on your machine.

## Run it

**Requirements:** Node.js 24.14+, npm 11+, Windows or macOS.

```bash
git clone https://github.com/JMAN730/OpenKanBanPro.git
cd OpenKanBanPro
npm install
npm start
```

That builds the app and opens the Electron window. From the launcher:

1. **Create project** — pick a folder and name, or  
2. **Open project** — choose an existing Open Kanban project folder, or  
3. **Quick start** — try a temporary sample board

## Develop with live reload

```bash
npm install
npm run dev
```

## Packaged app (optional)

```bash
npm run package
```

Then launch the binary under `out/win-unpacked/` (Windows) or the equivalent macOS output.

## License

Apache-2.0. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) if you want to contribute or report a vulnerability.
