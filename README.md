# Project Roadmap

A visual roadmap editor for how a project runs from first engagement to closeout, built with React Flow.

- Steps colour-coded by owner, plus input shapes (input, document, resource)
- Groups for milestones/phases that collapse into summary cards (Overview / Detailed)
- Several roadmaps side by side (e.g. direct client vs. partner)
- Saved in the browser's local storage; JSON import/export; optional Google Drive save

## Develop

```bash
npm install
npm run dev
```

## Deploy to GitHub Pages

```bash
npm run deploy
```

This builds the app and force-pushes `dist/` to the `gh-pages` branch.
