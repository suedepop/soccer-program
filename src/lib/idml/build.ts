/**
 * Hand-built IDML (InDesign Markup Language) generation.
 *
 * IDML is a zip of small XML "parts" (InDesign calls the format IDPkg —
 * "InDesign Package"), each describing one piece of a document: the resources
 * every page shares (fonts, colors, page setup), one file per physical
 * spread, and one file per text story. There is no InDesign SDK available
 * here to generate or validate against, so everything below is written
 * straight from the published IDML structure — every place that structure is
 * genuinely uncertain (rather than just tedious) is marked `ASSUMPTION:` so a
 * real "InDesign says X is wrong" report can jump straight to the right spot.
 *
 * That uncertainty turned out to be real: designmap.xml specifically — this
 * file's own from-scratch reconstruction of it — is what made every earlier
 * version of this generator's output unopenable ("Cannot open the file...
 * may not support the file format"), confirmed by bisecting against a real
 * InDesign-exported .idml piece by piece until only designmap.xml itself was
 * left as the untested variable. See designmapTemplate.ts's own doc comment
 * for the fix and why it works the way it does.
 *
 * This file only builds XML strings from a plain description of a page (see
 * {@link PageSpec}) — it does no rendering, no file I/O, and knows nothing
 * about ads, photos, or Puppeteer. src/lib/idml.ts gathers that description
 * and hands it here.
 *
 * Units: every coordinate a {@link PageSpec} carries is in points (1/72in),
 * with the page's own top-left as the origin and Y increasing downward —
 * the same convention CSS and this app's own layout math already use, just
 * at 72 units per inch instead of 96. That match is deliberate: it means the
 * geometry below is a straight unit conversion of AdCanvas's own box model,
 * never a re-derivation of it.
 */

import JSZip from 'jszip';
import { renderDesignmap } from './designmapTemplate';

// ---------------------------------------------------------------- numbers --

/** Trims IDML's coordinate soup down to something readable in a diff. */
function n(x: number): string {
  return (Math.round(x * 1000) / 1000).toString();
}

function pt(x: number, y: number): string {
  return `${n(x)} ${n(y)}`;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Every Self id in the document comes out of one counter, so none collide —
 * except designmapTemplate.ts's boilerplate (borrowed verbatim from a real
 * InDesign export) hardcodes a handful of its own "u"-prefixed Self ids,
 * e.g. Self="u369" through Self="u371" for its CrossReferenceFormats. Those
 * only look like decimal numbers; a real InDesign document's ids are
 * hex-ish opaque tokens, and that particular real file happened to assign
 * that range to boilerplate we now ship statically. A small test book never
 * ran this counter past a few hundred, so it never collided — but a real
 * production book (dozens of sheets, hundreds of stories) does, and once it
 * does, InDesign sees a duplicate Self id and refuses the file right after
 * it finishes importing images (the point where it wires up the object
 * graph). Starting well clear of every static id the template uses (the
 * highest is u371 = 371) makes a collision effectively impossible for any
 * realistic book size.
 */
class Ids {
  private next = 100000;
  make(prefix: string): string {
    return `${prefix}${this.next++}`;
  }
}

// ------------------------------------------------------------------ color --

// backgrounds.ts's colors{} fields are almost always hex, but a few
// (photoFrame, for a handful of backgrounds) are `rgba(r,g,b,a)` CSS strings
// instead — IDML's Color swatch has no alpha channel, so alpha is simply
// dropped, same as it already is for any translucency baked into a hex value.
function parseColorToRgb(color: string): [number, number, number] {
  const rgbMatch = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*[\d.]+\s*)?\)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  const h = color.replace('#', '');
  const full = h.length === 3
    ? h.split('').map((c) => c + c).join('')
    : h.padEnd(6, '0').slice(0, 6);
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

/** Every distinct text color in the book gets exactly one swatch, reused by every run that asks for it. */
class ColorRegistry {
  private byHex = new Map<string, string>();
  constructor(private ids: Ids) {}

  idFor(hex: string): string {
    const key = hex.toUpperCase();
    const existing = this.byHex.get(key);
    if (existing) return existing;
    const self = this.ids.make('Color/c');
    this.byHex.set(key, self);
    return self;
  }

  toXml(): string {
    const entries = [...this.byHex.entries()]
      .map(([hex, self]) => {
        const [r, g, b] = parseColorToRgb(hex);
        return `<Color Self="${self}" Model="Process" Space="RGB" ColorValue="${r} ${g} ${b}" Name="${escapeXml(hex)}"/>`;
      })
      .join('');
    // Black, Paper, and Registration are the three colors every InDesign
    // document ships with; declaring them ourselves (attributes matching a
    // real exported .idml) rather than assuming they already exist keeps
    // this package self-contained.
    return (
      `<Color Self="Color/Black" Model="Process" Space="CMYK" ColorValue="0 0 0 100" Name="Black" ColorEditable="false" ColorRemovable="false"/>` +
      `<Color Self="Color/Paper" Model="Process" Space="CMYK" ColorValue="0 0 0 0" Name="Paper" ColorEditable="false" ColorRemovable="false"/>` +
      `<Color Self="Color/Registration" Model="Registration" Space="CMYK" ColorValue="100 100 100 100" Name="Registration" ColorEditable="false" ColorRemovable="false"/>` +
      entries
    );
  }
}

// ----------------------------------------------------------------- fonts --

export type FontStyle = 'Regular' | 'Bold' | 'Italic' | 'Bold Italic';

/** One desktop font family, and which of its four styles a run actually used. */
class FontRegistry {
  private families = new Map<string, Set<FontStyle>>();

  use(family: string, style: FontStyle): void {
    const set = this.families.get(family) ?? new Set<FontStyle>();
    set.add(style);
    this.families.set(family, set);
  }

  toXml(): string {
    return [...this.families.entries()]
      .map(([family, styles]) => {
        const fonts = [...styles]
          .map((style) => {
            const ps = `${family.replace(/\s+/g, '')}-${style.replace(/\s+/g, '')}`;
            return (
              `<Font Self="Font/${escapeXml(ps)}" FontFamily="${escapeXml(family)}" Name="${escapeXml(
                family
              )}" FontStyleName="${escapeXml(style)}" PostScriptName="${escapeXml(ps)}" Status="Installed"/>`
            );
          })
          .join('');
        return `<FontFamily Self="FontFamily/${escapeXml(family)}" Name="${escapeXml(family)}">${fonts}</FontFamily>`;
      })
      .join('');
  }
}

// -------------------------------------------------------------- geometry --

/** A closed, straight-sided path — corners only, no curvature. */
function rectPathXml(x: number, y: number, w: number, h: number): string {
  const corners: [number, number][] = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  const points = corners
    .map(([px, py]) => `<PathPointType Anchor="${pt(px, py)}" LeftDirection="${pt(px, py)}" RightDirection="${pt(px, py)}"/>`)
    .join('');
  return `<Properties><PathGeometry><GeometryPathType PathOpen="false"><PathPointArray>${points}</PathPointArray></GeometryPathType></PathGeometry></Properties>`;
}

/** A true bezier circle/ellipse inscribed in the given box — the standard 4-point, kappa-handled construction. */
function ovalPathXml(x: number, y: number, w: number, h: number): string {
  const KAPPA = 0.5522847498;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const ox = rx * KAPPA;
  const oy = ry * KAPPA;
  const points = [
    { a: [cx, cy - ry], l: [cx - ox, cy - ry], r: [cx + ox, cy - ry] }, // top
    { a: [cx + rx, cy], l: [cx + rx, cy - oy], r: [cx + rx, cy + oy] }, // right
    { a: [cx, cy + ry], l: [cx + ox, cy + ry], r: [cx - ox, cy + ry] }, // bottom
    { a: [cx - rx, cy], l: [cx - rx, cy + oy], r: [cx - rx, cy - oy] }, // left
  ]
    .map(
      ({ a, l, r }) =>
        `<PathPointType Anchor="${pt(a[0], a[1])}" LeftDirection="${pt(l[0], l[1])}" RightDirection="${pt(r[0], r[1])}"/>`
    )
    .join('');
  return `<Properties><PathGeometry><GeometryPathType PathOpen="false"><PathPointArray>${points}</PathPointArray></GeometryPathType></PathGeometry></Properties>`;
}

// ------------------------------------------------------------------ model --

export interface TextRunSpec {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

export interface TextFrameSpec {
  /** Frame bounds, in points, absolute on the page (may be negative/overflow — InDesign clips to it either way). */
  x: number;
  y: number;
  w: number;
  h: number;
  align: 'left' | 'center' | 'right';
  /** Matches AdCanvas's own justifyContent for this box: 'center' for the name/message, 'top' for the attribution. */
  vAlign: 'top' | 'center';
  fontFamily: string;
  pointSize: number;
  leading: number;
  colorHex: string;
  /**
   * One array of runs per paragraph (i.e. one per line break in the source
   * text). Paragraph breaks are structural in IDML — a Story is an ordered
   * list of `<ParagraphStyleRange>`s — rather than an embedded newline
   * character, so the source's line breaks have to be split before this
   * point; see idml.ts's `splitParagraphs`.
   */
  paragraphs: TextRunSpec[][];
}

export interface ImageFrameSpec {
  /** The visible slot — what the frame clips to. Points, absolute on the page. */
  x: number;
  y: number;
  w: number;
  h: number;
  shape: 'rect' | 'circle';
  /** Relative to the .idml file once unzipped next to a Links/ folder — see idml.ts. */
  linkUri: string;
  pxW: number;
  pxH: number;
  /** Where the (possibly larger, panned/zoomed) placed image actually draws. Points, absolute. */
  imgX: number;
  imgY: number;
  imgW: number;
  imgH: number;
  /** Matches AdCanvas's photo-slot border — omitted for a slot laid out edge-to-edge (`bleed: true` in layouts.ts). */
  stroke?: { colorHex: string; weightPt: number };
}

export interface BackgroundSpec {
  linkUri: string;
  pxW: number;
  pxH: number;
  /** The bled rectangle this image fills — negative x/y, since it runs past the trim edge. Points, absolute. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageSpec {
  /** For a placeholder section page ("Front Cover", "Roster", ...): everything else on the page is ignored. */
  placeholderLabel?: string;
  background?: BackgroundSpec;
  images: ImageFrameSpec[];
  texts: TextFrameSpec[];
}

export interface BuildIdmlOptions {
  trimWIn: number;
  trimHIn: number;
  bleedIn: number;
}

// -------------------------------------------------------------- fragments --

function fontStyleFor(bold: boolean, italic: boolean): FontStyle {
  if (bold && italic) return 'Bold Italic';
  if (bold) return 'Bold';
  if (italic) return 'Italic';
  return 'Regular';
}

const JUSTIFICATION: Record<TextFrameSpec['align'], string> = {
  left: 'LeftAlign',
  center: 'CenterAlign',
  right: 'RightAlign',
};

/**
 * One story per text frame, rather than one story per page. Real InDesign
 * documents usually split it this way too — a story is "the text an editor
 * would select as one unit", and the name, message, and attribution are never
 * meant to flow into each other.
 */
function buildStory(
  storySelf: string,
  frame: TextFrameSpec,
  colors: ColorRegistry,
  fonts: FontRegistry
): string {
  const colorSelf = colors.idFor(frame.colorHex);

  const runXml = (run: TextRunSpec) => {
    const style = fontStyleFor(run.bold, run.italic);
    fonts.use(frame.fontFamily, style);
    return (
      `<CharacterStyleRange AppliedCharacterStyle="CharacterStyle/$ID/[No character style]" ` +
      `PointSize="${n(frame.pointSize)}" Leading="${n(frame.leading)}" FillColor="${colorSelf}" ` +
      `FontStyle="${style}" Underline="${run.underline}">` +
      `<Properties><AppliedFont type="string">${escapeXml(frame.fontFamily)}</AppliedFont></Properties>` +
      `<Content>${escapeXml(run.text)}</Content>` +
      `</CharacterStyleRange>`
    );
  };

  // An empty paragraph (a blank line the parent left in a message) still
  // needs one CharacterStyleRange, with an empty Content — omitting it would
  // silently collapse a blank line the parent typed on purpose.
  const paragraphsXml = frame.paragraphs
    .map((runs) => {
      const runsXml = (runs.length ? runs : [{ text: '', bold: false, italic: false, underline: false }])
        .map(runXml)
        .join('');
      return (
        `<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/$ID/NormalParagraphStyle" Justification="${JUSTIFICATION[frame.align]}">` +
        runsXml +
        `</ParagraphStyleRange>`
      );
    })
    .join('');

  return (
    `<Story Self="${storySelf}" AppliedTOCStyle="n" TrackChanges="false" StoryTitle="$ID/">` +
    `<StoryPreference OpticalMarginAlignment="false"/>` +
    paragraphsXml +
    `</Story>`
  );
}

/**
 * A placed raster inside a clipping frame. `frame` is the visible slot
 * (what the reader sees); `image` is where the full, possibly-larger picture
 * actually draws — the same relationship AdCanvas already computes with
 * `placePhoto()`, just carried straight through into two nested transforms
 * instead of two nested `<div>`s.
 */
function buildImageItem(
  frameSelf: string,
  imageSelf: string,
  linkSelf: string,
  shape: 'rect' | 'circle',
  frameBounds: { x: number; y: number; w: number; h: number },
  image: { x: number; y: number; w: number; h: number; pxW: number; pxH: number; linkUri: string },
  stroke?: { colorSelf: string; weightPt: number }
): string {
  const tag = shape === 'circle' ? 'Oval' : 'Rectangle';
  const pathXml =
    shape === 'circle'
      ? ovalPathXml(frameBounds.x, frameBounds.y, frameBounds.w, frameBounds.h)
      : rectPathXml(frameBounds.x, frameBounds.y, frameBounds.w, frameBounds.h);
  const sx = image.w / image.pxW;
  const sy = image.h / image.pxH;
  // The resolution the placed image actually prints at, given its size —
  // matches a real placed image's own ActualPpi/EffectivePpi attributes.
  // ActualPpi is fixed at 72 because every image this generator writes is
  // its own fresh, untagged JPEG (see idml.ts's resamplePhoto) — there is no
  // separate "what the file's own metadata claims" to report here.
  const effectivePpiX = Math.max(1, Math.round(72 / sx));
  const effectivePpiY = Math.max(1, Math.round(72 / sy));
  // StrokeWeight="0" rather than omitting the attribute: this is hand-built
  // XML, not something InDesign's own "new shape" defaults ever touched, so
  // there is no default stroke weight to fall back on here — an explicit
  // zero is the only way to be sure an unstroked slot stays unstroked
  // regardless of whatever StrokeColor a bare Rectangle/Oval defaults to.
  const strokeAttrs = stroke
    ? ` StrokeColor="${stroke.colorSelf}" StrokeWeight="${n(stroke.weightPt)}"`
    : ` StrokeWeight="0"`;
  return (
    `<${tag} Self="${frameSelf}" ItemLayer="ua" ItemTransform="1 0 0 1 0 0"${strokeAttrs}>` +
    pathXml +
    `<Image Self="${imageSelf}" ItemTransform="${n(sx)} 0 0 ${n(sy)} ${n(image.x)} ${n(image.y)}" ActualPpi="72 72" EffectivePpi="${effectivePpiX} ${effectivePpiY}">` +
    // A real placed image always carries its own GraphicBounds (the file's
    // pixel dimensions, as 0,0-Right,Bottom) — omitting it was one of a
    // handful of things this generator got right about the transform *math*
    // but still left the placed image showing the wrong crop/zoom in
    // InDesign, which suggests it uses this rather than reading the linked
    // file itself to know the image's native size for that transform.
    `<Properties><GraphicBounds Left="0" Top="0" Right="${image.pxW}" Bottom="${image.pxH}"/></Properties>` +
    // A real exported .idml always stores an absolute file: URI (whatever
    // the source file's actual path was at export time) — never a bare
    // relative one — so this leads with a slash to match that syntax, even
    // though the real resolved folder is wherever the .idml ends up sitting.
    // InDesign relinks a stored path that does not resolve by searching the
    // document's own folder and a Links/ subfolder next to it by filename,
    // which is what actually makes this work once unzipped.
    `<Link Self="${linkSelf}" LinkResourceURI="file:/${escapeXml(image.linkUri)}" LinkResourceFormat="$ID/JPEG" StoredState="Normal"/>` +
    `</Image>` +
    `</${tag}>`
  );
}

function buildTextFrameItem(frameSelf: string, storySelf: string, frame: TextFrameSpec): string {
  const vJust = frame.vAlign === 'center' ? 'CenterAlign' : 'TopAlign';
  return (
    `<TextFrame Self="${frameSelf}" ParentStory="${storySelf}" PreviousTextFrame="n" NextTextFrame="n" ` +
    `ItemLayer="ua" ItemTransform="1 0 0 1 0 0">` +
    rectPathXml(frame.x, frame.y, frame.w, frame.h) +
    `<TextFramePreference VerticalJustification="${vJust}"/>` +
    `</TextFrame>`
  );
}

/** A blank labeled marker page — "Front Cover", "Roster", the rest of PROGRAM_PLACEHOLDERS. */
function buildPlaceholderItems(
  label: string,
  trimWpt: number,
  trimHpt: number,
  storySelf: string,
  ids: Ids,
  colors: ColorRegistry,
  fonts: FontRegistry
): {
  itemsXml: string;
  storyXml: string;
} {
  const frameSelf = ids.make('u');
  const frame: TextFrameSpec = {
    x: trimWpt * 0.1,
    y: trimHpt * 0.46,
    w: trimWpt * 0.8,
    h: trimHpt * 0.08,
    align: 'center',
    vAlign: 'center',
    // Minion Pro ships with every InDesign install, so a page that exists only
    // to be replaced before printing never itself trips a "missing font"
    // warning.
    fontFamily: 'Minion Pro',
    pointSize: 28,
    leading: 34,
    colorHex: '#999999',
    paragraphs: [[{ text: label, bold: true, italic: false, underline: false }]],
  };
  return {
    itemsXml: buildTextFrameItem(frameSelf, storySelf, frame),
    storyXml: buildStory(storySelf, frame, colors, fonts),
  };
}

// -------------------------------------------------------------- assembly --

const IDPKG_NS = 'http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging';
// META-INF/container.xml is the OASIS Open Container Format container, not
// an idPkg part — confirmed against a real InDesign-exported .idml, which is
// also where this DOMVersion (a current-generation InDesign) comes from.
const CONTAINER_NS = 'urn:oasis:names:tc:opendocument:xmlns:container';
const DOM_VERSION = '20.4';

function part(rootTag: string, inner: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<idPkg:${rootTag} xmlns:idPkg="${IDPKG_NS}" DOMVersion="${DOM_VERSION}">${inner}</idPkg:${rootTag}>`
  );
}

export async function buildIdml(pages: PageSpec[], opts: BuildIdmlOptions): Promise<Buffer> {
  const ids = new Ids();
  const colors = new ColorRegistry(ids);
  const fonts = new FontRegistry();

  const trimWpt = opts.trimWIn * 72;
  const trimHpt = opts.trimHIn * 72;
  const bleedPt = opts.bleedIn * 72;

  const spreadFiles: { name: string; xml: string }[] = [];
  const storyFiles: { name: string; xml: string }[] = [];
  const storySelfIds: string[] = [];
  let firstPageSelf = '';

  pages.forEach((page, pageIndex) => {
    const spreadSelf = ids.make('u');
    const pageSelf = ids.make('u');
    if (pageIndex === 0) firstPageSelf = pageSelf;
    let itemsXml = '';

    if (page.placeholderLabel !== undefined) {
      const storySelf = ids.make('u');
      const { itemsXml: labelXml, storyXml } = buildPlaceholderItems(
        page.placeholderLabel,
        trimWpt,
        trimHpt,
        storySelf,
        ids,
        colors,
        fonts
      );
      itemsXml += labelXml;
      storySelfIds.push(storySelf);
      storyFiles.push({ name: `Stories/Story_${storySelf}.xml`, xml: part('Story', storyXml) });
    } else {
      if (page.background) {
        const frameSelf = ids.make('u');
        const imageSelf = ids.make('u');
        const linkSelf = ids.make('u');
        itemsXml += buildImageItem(frameSelf, imageSelf, linkSelf, 'rect', page.background, {
          ...page.background,
        });
      }

      for (const img of page.images) {
        const frameSelf = ids.make('u');
        const imageSelf = ids.make('u');
        const linkSelf = ids.make('u');
        const stroke = img.stroke
          ? { colorSelf: colors.idFor(img.stroke.colorHex), weightPt: img.stroke.weightPt }
          : undefined;
        itemsXml += buildImageItem(
          frameSelf,
          imageSelf,
          linkSelf,
          img.shape,
          img,
          {
            x: img.imgX,
            y: img.imgY,
            w: img.imgW,
            h: img.imgH,
            pxW: img.pxW,
            pxH: img.pxH,
            linkUri: img.linkUri,
          },
          stroke
        );
      }

      for (const text of page.texts) {
        // No text, no frame — an empty message/attribution would otherwise
        // still cost a story and an invisible frame for nothing.
        if (!text.paragraphs.some((p) => p.some((r) => r.text.length > 0))) continue;
        const frameSelf = ids.make('u');
        const storySelf = ids.make('u');
        itemsXml += buildTextFrameItem(frameSelf, storySelf, text);
        storySelfIds.push(storySelf);
        storyFiles.push({
          name: `Stories/Story_${storySelf}.xml`,
          xml: part('Story', buildStory(storySelf, text, colors, fonts)),
        });
      }
    }

    const pageXml =
      `<Page Self="${pageSelf}" Name="${pageIndex + 1}" AppliedMaster="n" OverrideList="" ` +
      `GeometricBounds="0 0 ${n(trimHpt)} ${n(trimWpt)}" ItemTransform="1 0 0 1 0 0"/>`;
    const spreadXml =
      `<Spread Self="${spreadSelf}" FlattenerOverride="Default" ShowMasterItems="true" PageCount="1" AllowPageShuffle="false">` +
      pageXml +
      itemsXml +
      `</Spread>`;
    spreadFiles.push({ name: `Spreads/Spread_${spreadSelf}.xml`, xml: part('Spread', spreadXml) });
  });

  const fontsXml = part('Fonts', fonts.toXml());
  const graphicXml = part('Graphic', colors.toXml());
  const preferencesXml = part(
    'Preferences',
    `<DocumentPreference Self="dp" PageWidth="${n(trimWpt)}" PageHeight="${n(trimHpt)}" ` +
      `PagesPerDocument="${pages.length}" FacingPages="false" ` +
      `DocumentBleedTopOffset="${n(bleedPt)}" DocumentBleedBottomOffset="${n(bleedPt)}" ` +
      `DocumentBleedInsideOrLeftOffset="${n(bleedPt)}" DocumentBleedOutsideOrRightOffset="${n(bleedPt)}"/>`
  );
  // Default paragraph/character styles wrapped in root style groups —
  // matches a real exported .idml's Resources/Styles.xml exactly (that file
  // declares NormalParagraphStyle directly, with no separate
  // "[No paragraph style]" entry or BasedOn chain).
  const stylesXml = part(
    'Styles',
    `<RootParagraphStyleGroup Self="rpsg">` +
      `<ParagraphStyle Self="ParagraphStyle/$ID/NormalParagraphStyle" Name="$ID/NormalParagraphStyle"/>` +
      `</RootParagraphStyleGroup>` +
      `<RootCharacterStyleGroup Self="rcsg">` +
      `<CharacterStyle Self="CharacterStyle/$ID/[No character style]" Name="$ID/[No character style]"/>` +
      `</RootCharacterStyleGroup>`
  );

  const designmap = renderDesignmap({
    storyList: storySelfIds.join(' '),
    spreadRefs: spreadFiles.map((s) => `<idPkg:Spread src="${s.name}" />`).join('\n\t'),
    storyRefs: storyFiles.map((s) => `<idPkg:Story src="${s.name}" />`).join('\n\t'),
    layers: `<Layer Self="ua" Name="Layer 1" Visible="true" Locked="false" IgnoreWrap="false" ShowGuides="true" LockGuides="false" UI="true" Expendable="true" Printable="true" />`,
    activeLayerSelf: 'ua',
    firstPageSelf,
    pageCount: pages.length,
    domVersion: DOM_VERSION,
  });

  // The Open Container Format wrapper every IDML/INDD/INX package uses,
  // confirmed against a real InDesign-exported .idml — its namespace is
  // OASIS's, not Adobe's idPkg one designmap.xml and the resource parts use.
  const containerXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<container version="1.0" xmlns="${CONTAINER_NS}"><rootfiles><rootfile full-path="designmap.xml" media-type="text/xml"/></rootfiles></container>`;

  const zip = new JSZip();
  // JSZip defaults to a separate zero-length entry for every intermediate
  // folder (META-INF/, Resources/, ...) and to storing every entry
  // uncompressed unless told otherwise — neither matches a real exported
  // .idml, which has no folder entries at all and deflates everything
  // except mimetype. Confirmed against a real file: an admin-reported
  // "Cannot open the file" from InDesign survived a content-level fix (the
  // container namespace), which points at the container itself rather than
  // anything designmap.xml says — this is the next-most-likely mismatch.
  const add = (name: string, content: string, opts?: { compression?: 'STORE' }) =>
    zip.file(name, content, { createFolders: false, ...opts });
  // Must be the first entry, stored rather than deflated, per the IDML spec.
  add('mimetype', 'application/vnd.adobe.indesign-idml-package', { compression: 'STORE' });
  add('META-INF/container.xml', containerXml);
  add('designmap.xml', designmap);
  add('Resources/Graphic.xml', graphicXml);
  add('Resources/Fonts.xml', fontsXml);
  add('Resources/Styles.xml', stylesXml);
  add('Resources/Preferences.xml', preferencesXml);
  for (const s of spreadFiles) add(s.name, s.xml);
  for (const s of storyFiles) add(s.name, s.xml);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
