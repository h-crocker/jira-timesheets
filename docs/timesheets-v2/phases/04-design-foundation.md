# Phase 04: Design foundation

**Goal.** The design tokens, base styles, primitives, icons, theme switching and the dialog
component, exactly as in the mockup.

**Read first.** `docs/timesheets-v2/design.md` ("How to port the mockup", "Motion and theme"),
`docs/timesheets-v2/mockup.html` (the `<style>` block and the `<svg>` sprite), `src/styles.scss`,
`src/index.html`, `angular.json`.

**Dependencies allowed.** None.

## Tasks

### 04.1 Tokens

Create `src/styles/_tokens.scss` from the mockup's `TOKENS START` … `TOKENS END` block, unchanged
(a mixin for the repeated dark values is fine).

### 04.2 Base and primitives

Create `src/styles/_base.scss` (mockup "Base") and `src/styles/_components.scss` (mockup
"Primitives"). `src/styles.scss` imports tokens, base and components, in that order. Include the
`[hidden] { display: none !important; }` rule and a `prefers-reduced-motion: reduce` rule that
removes transitions.

### 04.3 Icons

Copy the mockup's `<svg>` sprite into `src/index.html` (first child of `<body>`). Create
`src/app/components/icon/icon.ts` (`app-icon`, input `name`), rendering
`<svg class="icon" aria-hidden="true"><use [attr.href]="'#i-' + name()"></use></svg>`.

### 04.4 Theme

`src/app/services/theme.ts`: a pure `applyTheme(theme: 'system' | 'light' | 'dark', root: HTMLElement)`
that sets `data-theme` for light/dark and removes it for system. The app calls it at start-up and
whenever `settings().theme` changes (wire it in `App` with an `effect`).

### 04.5 Dialog component

`src/app/components/dialog/dialog.ts` (`app-dialog`), as specified in design.md: wraps a native
`<dialog class="dialog">` (plus `dialog-sm` when `size` is `'sm'`), header with `heading` and a ×
button (`aria-label="Close"`, hidden when not `dismissable`), projected `[dialog-body]` and
`[dialog-footer]`. When `open` becomes true call `showModal()`; when false call `close()`. Emit
`closed` on the dialog's `close` event. When not `dismissable`, Escape must never close it: prevent
the `cancel` event, prevent `keydown` Escape and set `closedby="none"` (Chrome closes the dialog on
a repeated Escape if only `cancel` is prevented). Label the dialog with the heading
(`aria-labelledby`).

### 04.6 Budget

If the new global styles push `anyComponentStyle` or the initial bundle over a warning budget,
don't raise the budget: move shared rules into `src/styles/` instead.

## Tests

`applyTheme` sets/removes the attribute. Dialog: opening calls `showModal` (stub
`HTMLDialogElement.prototype.showModal`/`close` in jsdom), emits `closed`, Escape is blocked when
not dismissable. Icon renders the right `href`.

## Done when

- [ ] `_tokens.scss` matches the mockup's token block value for value.
- [ ] `npm run check` passes (the new SCSS passes the style lint).
- [ ] The existing UI still works (it may look slightly different because of the new base styles;
      that's expected and fixed by later phases).
