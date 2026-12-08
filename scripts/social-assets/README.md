# Social-card font source

The social-card generator uses the unmodified Inter variable font so rendering does not depend on machine fonts or external font requests. Inter is also the font family used in the website's shared design system.

- Project: https://github.com/rsms/inter
- Font source: https://github.com/google/fonts/blob/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf
- License: SIL Open Font License 1.1, included in `OFL.txt`.
- Retrieved: 2026-12-06.
- SHA-256 of `Inter.ttf`: `29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031`.

Run `node scripts/build-social-images.cjs` after `npm ci` to rebuild the committed SVG/PNG files and manifest. Rendering uses pinned `@resvg/resvg-js` with system font loading disabled. Run `node --test scripts/test-social-images.cjs` to check real PNG dimensions, sizes, official-logo preservation and SVG/PNG consistency.

The icon in every card comes directly from the repository's official `apple-touch-icon.png`; the graphite, muted gray and sage colors match `assets/site-design.css`. No dashboard components or styles are changed by this generator.
