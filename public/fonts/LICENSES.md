# Font licenses

The `.woff2` files in this folder are third-party fonts, redistributed here
under their own licenses — not covered by this project's license. They are
committed rather than fetched at build time so the browser preview and the
headless-Chrome print render always load byte-identical files (see
`scripts/fetch-fonts.mjs`).

All were downloaded from Google Fonts, latin subset only.

| Font | Designer(s) | License |
| --- | --- | --- |
| Montserrat | Julieta Ulanovsky, Sol Matas, Juan Pablo del Peral, Jacques Le Bailly | SIL Open Font License 1.1 |
| Oswald | Vernon Adams, Kalapi Gajjar, Cyreal | SIL Open Font License 1.1 |
| Anton | Vernon Adams | SIL Open Font License 1.1 |
| Bebas Neue | Ryoichi Tsunekawa (Dharma Type) | SIL Open Font License 1.1 |
| Nunito | Vernon Adams, Cyreal, Jacques Le Bailly | SIL Open Font License 1.1 |
| Playfair Display | Claus Eggers Sørensen | SIL Open Font License 1.1 |
| Lora | Cyreal | SIL Open Font License 1.1 |
| Dancing Script | Impallari Type (Pablo Impallari) | SIL Open Font License 1.1 |
| Special Elite | Astigmatic (AOETI) | Apache License 2.0 |

`roboto-regular.ttf` and `roboto-bold.ttf` are a separate pair, static (not
variable) TrueType files rather than `.woff2` — pdf-lib's font embedder
(`@pdf-lib/fontkit`) needs raw sfnt data to embed a real font program into a
PDF, which a `.woff2` doesn't give it. They exist only so the Program PDF's
placeholder pages (`lib/pdfPlaceholder.ts`) can embed actual font data instead
of referencing pdf-lib's built-in `StandardFonts`, which a print RIP can
legitimately flag as "not embedded".

| Font | Designer(s) | License |
| --- | --- | --- |
| Roboto | Christian Robertson | Apache License 2.0 |

The SIL Open Font License 1.1 permits redistribution — bundled or standalone —
provided the fonts are not sold on their own and this notice travels with them.
Full text: <https://openfontlicense.org>

Apache License 2.0 full text: <https://www.apache.org/licenses/LICENSE-2.0>

Each font's canonical license and metadata live at
`https://fonts.google.com/specimen/<Font+Name>/license`.
