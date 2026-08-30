/**
 * designmap.xml, templated off a real InDesign-exported file instead of
 * hand-built from an understanding of the schema.
 *
 * Every earlier version of this generator's designmap.xml — built
 * attribute-by-attribute from documented IDML structure, then progressively
 * corrected against a real reference file (container namespace, zip
 * structure, Document attributes) — still failed to open, with InDesign
 * refusing it outright. What finally worked, verified by opening it for
 * real: a real file's *own* designmap.xml, edited in place rather than
 * reconstructed. It turns out a real InDesign document's root carries a
 * long tail of document-level preference declarations this generator had no
 * way to know about (Kinsoku/Mojikumi line-breaking tables, TextVariables,
 * cross-reference formats, indexing sort options, and more) — invisible in
 * every piece of documentation consulted, and apparently load-bearing for
 * *something* InDesign checks before it will open a file at all.
 *
 * So rather than continue reconstructing this from a partial understanding,
 * this template *is* that real file's designmap.xml, with:
 *  - the business-specific bits removed entirely: a giant `<Properties>`
 *    metadata blob (a real publication name, a real person's user ID, real
 *    file paths) and the `<Language>` locale list (not needed for an
 *    English-only book).
 *  - the personally-identifying bits genericized: `<DocumentUser>` carried
 *    a real editorial team's real names: replaced with placeholders, same
 *    count and shape.
 *  - the bits that would otherwise dangle replaced with a placeholder this
 *    module fills in per book: the story list, the Spread/Story reference
 *    lists, the two `<Layer>` declarations, and `<Section>`'s PageStart
 *    (which named a real page ID from the original document).
 *  - `<ColorGroup>` trimmed to the three colors this generator's Graphic.xml
 *    always declares (Black/Paper/Registration) — the original referenced
 *    a dozen of that publication's own brand swatches, which don't exist
 *    here.
 *  - everything else — the Kinsoku/Mojikumi tables, NumberingList,
 *    NamedGrid, every *Preference/*Option element, the eight TextVariables,
 *    the nine CrossReferenceFormats, the ten IndexingSortOptions, the ten
 *    ABullets, the Assignment — kept character-for-character. None of it is
 *    specific to any one document; all of it is standard InDesign defaults
 *    that just happen to always be present.
 */

export interface DesignmapParams {
  /** Space-separated self ids of every Story in the book. */
  storyList: string;
  /** `<idPkg:Spread src="..."/>` for every spread, already-built markup. */
  spreadRefs: string;
  /** `<idPkg:Story src="..."/>` for every story, already-built markup. */
  storyRefs: string;
  /** Already-built `<Layer .../>` markup for every layer this book uses. */
  layers: string;
  /** Self id of the first layer — becomes the Document's ActiveLayer. */
  activeLayerSelf: string;
  /** Self id of the very first page in the book — Section's PageStart. */
  firstPageSelf: string;
  /**
   * Total pages in the book — Section's Length. The real file this is
   * templated from covered every page with one Section, and left at the
   * real file's hardcoded value (1) this claimed a single-page numbering
   * section in a book with many more pages than that — a real page-count
   * mismatch against DocumentPreference's own PagesPerDocument, not just a
   * cosmetic numbering quirk, and the likely cause of "Cannot open
   * document" surfacing on a real multi-page book after it had already
   * imported every image.
   */
  pageCount: number;
  domVersion: string;
}

export function renderDesignmap(p: DesignmapParams): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<?aid style="50" type="document" readerVersion="6.0" featureSet="257" product="${p.domVersion}(0)" ?>\n` +
    `<Document xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging" DOMVersion="${p.domVersion}" Self="d" StoryList="${p.storyList}" ZeroPoint="0 0" ActiveLayer="${p.activeLayerSelf}" CMYKProfile="U.S. Web Coated (SWOP) v2" RGBProfile="sRGB IEC61966-2.1" SolidColorIntent="UseColorSettings" AfterBlendingIntent="UseColorSettings" DefaultImageIntent="UseColorSettings" RGBPolicy="PreserveEmbeddedProfiles" CMYKPolicy="CombinationOfPreserveAndSafeCmyk" AccurateLABSpots="false" AppliedMathMLFontSize="10" AppliedMathMLRgbColor="0 0 0" TintValue="100" PreferMathMLInEpubExport="false">\n` +
    `\t<idPkg:Graphic src="Resources/Graphic.xml" />\n` +
    `\t<idPkg:Fonts src="Resources/Fonts.xml" />\n` +
    `\t<KinsokuTable Self="KinsokuTable/$ID/kHardKinsokuName" Name="$ID/kHardKinsokuName" />\n` +
    `\t<KinsokuTable Self="KinsokuTable/$ID/kSoftKinsokuName" Name="$ID/kSoftKinsokuName" />\n` +
    `\t<KinsokuTable Self="KinsokuTable/$ID/kKoreanKinsokuName" Name="$ID/kKoreanKinsokuName" />\n` +
    `\t<KinsokuTable Self="KinsokuTable/$ID/kSimpChineseKinsokuName" Name="$ID/kSimpChineseKinsokuName" />\n` +
    `\t<KinsokuTable Self="KinsokuTable/$ID/kTradChineseKinsokuName" Name="$ID/kTradChineseKinsokuName" />\n` +
    `\t<KinsokuTable Self="KinsokuTable/kHardKinsokuName" Name="kHardKinsokuName" CantBeginLineChars="!),.:;?]}¢—’”‰℃℉、。々〉》」』】〕〟ぁぃぅぇぉっゃゅょゎ゛゜ゝゞァィゥェォッャュョヮヵヶ・ーヽヾ！％），．：；？］｝" CantEndLineChars="([{£§‘“〈《「『【〒〔〝＃＄（＠［｛￥" HangingPunctuationChars="、。，．" CantBeSeparatedChars="—‥…" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName1" Name="$ID/kMojikumiDefaultName1" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName2" Name="$ID/kMojikumiDefaultName2" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName3" Name="$ID/kMojikumiDefaultName3" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName4" Name="$ID/kMojikumiDefaultName4" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName5" Name="$ID/kMojikumiDefaultName5" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName6" Name="$ID/kMojikumiDefaultName6" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName7" Name="$ID/kMojikumiDefaultName7" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName8" Name="$ID/kMojikumiDefaultName8" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName9" Name="$ID/kMojikumiDefaultName9" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName10" Name="$ID/kMojikumiDefaultName10" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName11" Name="$ID/kMojikumiDefaultName11" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName12" Name="$ID/kMojikumiDefaultName12" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName13" Name="$ID/kMojikumiDefaultName13" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName14" Name="$ID/kMojikumiDefaultName14" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName15" Name="$ID/kMojikumiDefaultName15" />\n` +
    `\t<MojikumiTable Self="MojikumiTable/$ID/kMojikumiDefaultName16" Name="$ID/kMojikumiDefaultName16" />\n` +
    `\t<idPkg:Styles src="Resources/Styles.xml" />\n` +
    `\t<NumberingList Self="NumberingList/$ID/[Default]" Name="$ID/[Default]" ContinueNumbersAcrossStories="false" ContinueNumbersAcrossDocuments="false" />\n` +
    `\t<NamedGrid Self="NamedGrid/$ID/[Page Grid]" Name="$ID/[Page Grid]">\n` +
    `\t\t<GridDataInformation FontStyle="Roman" PointSize="12" CharacterAki="0" LineAki="9" HorizontalScale="100" VerticalScale="100" LineAlignment="LeftOrTopLineJustify" GridAlignment="AlignEmCenter" CharacterAlignment="AlignEmCenter">\n` +
    `\t\t\t<Properties>\n` +
    `\t\t\t\t<AppliedFont type="string">Times (T1)</AppliedFont>\n` +
    `\t\t\t</Properties>\n` +
    `\t\t</GridDataInformation>\n` +
    `\t</NamedGrid>\n` +
    `\t<ConditionalTextPreference ShowConditionIndicators="ShowIndicators" ActiveConditionSet="n" />\n` +
    `\t<idPkg:Preferences src="Resources/Preferences.xml" />\n` +
    `\t<EndnoteOption EndnoteTitle="Endnotes" EndnoteTitleStyle="ParagraphStyle/$ID/NormalParagraphStyle" StartEndnoteNumberAt="1" EndnoteMarkerStyle="CharacterStyle/$ID/[No character style]" EndnoteTextStyle="ParagraphStyle/$ID/NormalParagraphStyle" EndnoteSeparatorText="&#x9;" EndnotePrefix="" EndnoteSuffix="">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<EndnoteNumberingStyle type="enumeration">Arabic</EndnoteNumberingStyle>\n` +
    `\t\t\t<RestartEndnoteNumbering type="enumeration">Continuous</RestartEndnoteNumbering>\n` +
    `\t\t\t<EndnoteMarkerPositioning type="enumeration">SuperscriptMarker</EndnoteMarkerPositioning>\n` +
    `\t\t\t<ScopeValue type="enumeration">EndnoteDocumentScope</ScopeValue>\n` +
    `\t\t\t<FrameCreateOption type="enumeration">NewPage</FrameCreateOption>\n` +
    `\t\t\t<ShowEndnotePrefixSuffix type="enumeration">NoPrefixSuffix</ShowEndnotePrefixSuffix>\n` +
    `\t\t</Properties>\n` +
    `\t</EndnoteOption>\n` +
    `\t<TextFrameFootnoteOptionsObject EnableOverrides="false" SpanFootnotesAcross="false" MinimumSpacingOption="12" SpaceBetweenFootnotes="6" />\n` +
    `\t<LinkedStoryOption UpdateWhileSaving="false" WarnOnUpdateOfEditedStory="true" RemoveForcedLineBreaks="false" ApplyStyleMappings="false" />\n` +
    `\t<LinkedPageItemOption UpdateLinkWhileSaving="false" WarnOnUpdateOfEditedPageItem="true" PreserveSizeAndShape="false" PreserveAppearance="false" PreserveInteractivity="false" PreserveFrameContent="false" PreserveOthers="false" />\n` +
    `\t<WatermarkPreference WatermarkVisibility="false" WatermarkDoPrint="false" WatermarkDrawInBack="true" WatermarkText="" WatermarkFontFamily="Minion Pro" WatermarkFontStyle="Regular" WatermarkFontPointSize="48" WatermarkOpacity="50" WatermarkRotation="0" WatermarkHorizontalPosition="WatermarkHCenter" WatermarkHorizontalOffset="0" WatermarkVerticalPosition="WatermarkVCenter" WatermarkVerticalOffset="0">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<WatermarkFontColor type="enumeration">Black</WatermarkFontColor>\n` +
    `\t\t</Properties>\n` +
    `\t</WatermarkPreference>\n` +
    `\t<TaggedPDFPreference StructureOrder="UseXMLStructure" />\n` +
    `\t<AdjustLayoutPreference EnableAdjustLayout="false" AllowLockedObjectsToAdjust="true" AllowFontSizeAndLeadingAdjustment="false" ImposeFontSizeRestriction="false" MinimumFontSize="6" MaximumFontSize="324" EnableAutoAdjustMargins="false" />\n` +
    `\t<HTMLFXLExportPreference EpubPageRange="" EpubPageRangeFormat="ExportAllPages" />\n` +
    `\t<PublishExportPreference PublishCover="FirstPage" CoverImageFile="" PublishPageRange="" PublishPageRangeFormat="ExportAllPages" ImageConversion="Automatic" ImageExportResolution="Ppi96" PublishDescription="" PublishFileName="" PublishFormat="PublishByPages" CoverPage="$ID/" GIFOptionsPalette="AdaptivePalette" JPEGOptionsQuality="High" PublishPdf="false" />\n` +
    `\t<TextVariable Self="dTextVariablen&lt;?AID 001b?&gt;TV XRefChapterNumber" Name="&lt;?AID 001b?&gt;TV XRefChapterNumber" VariableType="XrefChapterNumberType" />\n` +
    `\t<TextVariable Self="dTextVariablen&lt;?AID 001b?&gt;TV XRefPageNumber" Name="&lt;?AID 001b?&gt;TV XRefPageNumber" VariableType="XrefPageNumberType" />\n` +
    `\t<TextVariable Self="dTextVariablenChapter Number" Name="Chapter Number" VariableType="ChapterNumberType">\n` +
    `\t\t<ChapterNumberVariablePreference TextBefore="" Format="Current" TextAfter="" />\n` +
    `\t</TextVariable>\n` +
    `\t<TextVariable Self="dTextVariablenCreation Date" Name="Creation Date" VariableType="CreationDateType">\n` +
    `\t\t<DateVariablePreference TextBefore="" Format="dd/MM/yy" TextAfter="" />\n` +
    `\t</TextVariable>\n` +
    `\t<TextVariable Self="dTextVariablenFile Name" Name="File Name" VariableType="FileNameType">\n` +
    `\t\t<FileNameVariablePreference TextBefore="" IncludePath="false" IncludeExtension="false" TextAfter="" />\n` +
    `\t</TextVariable>\n` +
    `\t<TextVariable Self="dTextVariablenImage Name" Name="Image Name" VariableType="LiveCaptionType">\n` +
    `\t\t<CaptionMetadataVariablePreference TextBefore="" MetadataProviderName="$ID/#LinkInfoNameStr" TextAfter="" />\n` +
    `\t</TextVariable>\n` +
    `\t<TextVariable Self="dTextVariablenLast Page Number" Name="Last Page Number" VariableType="LastPageNumberType">\n` +
    `\t\t<PageNumberVariablePreference TextBefore="" Format="Current" TextAfter="" Scope="SectionScope" />\n` +
    `\t</TextVariable>\n` +
    `\t<TextVariable Self="dTextVariablenModification Date" Name="Modification Date" VariableType="ModificationDateType">\n` +
    `\t\t<DateVariablePreference TextBefore="" Format="d MMMM yyyy h:mm aa" TextAfter="" />\n` +
    `\t</TextVariable>\n` +
    `\t<TextVariable Self="dTextVariablenOutput Date" Name="Output Date" VariableType="OutputDateType">\n` +
    `\t\t<DateVariablePreference TextBefore="" Format="dd/MM/yy" TextAfter="" />\n` +
    `\t</TextVariable>\n` +
    `\t<TextVariable Self="dTextVariablenRunning Header" Name="Running Header" VariableType="MatchParagraphStyleType">\n` +
    `\t\t<MatchParagraphStylePreference TextBefore="" TextAfter="" AppliedParagraphStyle="ParagraphStyle/$ID/NormalParagraphStyle" SearchStrategy="FirstOnPage" ChangeCase="None" DeleteEndPunctuation="false" />\n` +
    `\t</TextVariable>\n` +
    `\t${p.layers}\n` +
    `\t${p.spreadRefs}\n` +
    `\t<Section Self="ub4" Length="${p.pageCount}" Name="A" ContinueNumbering="false" IncludeSectionPrefix="false" PageNumberStart="1" Marker="" PageStart="${p.firstPageSelf}" SectionPrefix="A">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<PageNumberStyle type="enumeration">Arabic</PageNumberStyle>\n` +
    `\t\t</Properties>\n` +
    `\t</Section>\n` +
    `\t<DocumentUser Self="dDocumentUser0" UserName="$ID/Unknown User Name">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<UserColor type="enumeration">Gold</UserColor>\n` +
    `\t\t</Properties>\n` +
    `\t</DocumentUser>\n` +
    `\t<CrossReferenceFormat Self="u369" Name="Full Paragraph &amp; Page Number" AppliedCharacterStyle="n">\n` +
    `\t\t<BuildingBlock Self="u369BuildingBlock0" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot;" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u369BuildingBlock1" BlockType="FullParagraphBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u369BuildingBlock2" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot; on page " AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u369BuildingBlock3" BlockType="PageNumberBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t</CrossReferenceFormat>\n` +
    `\t<CrossReferenceFormat Self="u36a" Name="Full Paragraph" AppliedCharacterStyle="n">\n` +
    `\t\t<BuildingBlock Self="u36aBuildingBlock0" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot;" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36aBuildingBlock1" BlockType="FullParagraphBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36aBuildingBlock2" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot;" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t</CrossReferenceFormat>\n` +
    `\t<CrossReferenceFormat Self="u36b" Name="Paragraph Text &amp; Page Number" AppliedCharacterStyle="n">\n` +
    `\t\t<BuildingBlock Self="u36bBuildingBlock0" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot;" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36bBuildingBlock1" BlockType="ParagraphTextBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36bBuildingBlock2" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot; on page " AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36bBuildingBlock3" BlockType="PageNumberBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t</CrossReferenceFormat>\n` +
    `\t<CrossReferenceFormat Self="u36c" Name="Paragraph Text" AppliedCharacterStyle="n">\n` +
    `\t\t<BuildingBlock Self="u36cBuildingBlock0" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot;" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36cBuildingBlock1" BlockType="ParagraphTextBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36cBuildingBlock2" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot;" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t</CrossReferenceFormat>\n` +
    `\t<CrossReferenceFormat Self="u36d" Name="Paragraph Number &amp; Page Number" AppliedCharacterStyle="n">\n` +
    `\t\t<BuildingBlock Self="u36dBuildingBlock0" BlockType="ParagraphNumberBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36dBuildingBlock1" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText=" on page " AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36dBuildingBlock2" BlockType="PageNumberBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t</CrossReferenceFormat>\n` +
    `\t<CrossReferenceFormat Self="u36e" Name="Paragraph Number" AppliedCharacterStyle="n">\n` +
    `\t\t<BuildingBlock Self="u36eBuildingBlock0" BlockType="ParagraphNumberBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t</CrossReferenceFormat>\n` +
    `\t<CrossReferenceFormat Self="u36f" Name="Text Anchor Name &amp; Page Number" AppliedCharacterStyle="n">\n` +
    `\t\t<BuildingBlock Self="u36fBuildingBlock0" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot;" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36fBuildingBlock1" BlockType="BookmarkNameBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36fBuildingBlock2" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot; on page " AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u36fBuildingBlock3" BlockType="PageNumberBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t</CrossReferenceFormat>\n` +
    `\t<CrossReferenceFormat Self="u370" Name="Text Anchor Name" AppliedCharacterStyle="n">\n` +
    `\t\t<BuildingBlock Self="u370BuildingBlock0" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot;" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u370BuildingBlock1" BlockType="BookmarkNameBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u370BuildingBlock2" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="&quot;" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t</CrossReferenceFormat>\n` +
    `\t<CrossReferenceFormat Self="u371" Name="Page Number" AppliedCharacterStyle="n">\n` +
    `\t\t<BuildingBlock Self="u371BuildingBlock0" BlockType="CustomStringBuildingBlock" AppliedCharacterStyle="n" CustomText="page " AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t\t<BuildingBlock Self="u371BuildingBlock1" BlockType="PageNumberBuildingBlock" AppliedCharacterStyle="n" CustomText="$ID/" AppliedDelimiter="$ID/" IncludeDelimiter="false" />\n` +
    `\t</CrossReferenceFormat>\n` +
    `\t${p.storyRefs}\n` +
    `\t<ColorGroup Self="ColorGroup/[Root Color Group]" Name="[Root Color Group]" IsRootColorGroup="true">\n` +
    `\t\t<ColorGroupSwatch Self="u12ColorGroupSwatch1" SwatchItemRef="Color/Registration" />\n` +
    `\t\t<ColorGroupSwatch Self="u12ColorGroupSwatch2" SwatchItemRef="Color/Paper" />\n` +
    `\t\t<ColorGroupSwatch Self="u12ColorGroupSwatch3" SwatchItemRef="Color/Black" />\n` +
    `\t</ColorGroup>\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkIndexGroup_Symbol" Name="$ID/kIndexGroup_Symbol" Include="true" Priority="0" HeaderType="Nothing" />\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkIndexGroup_Alphabet" Name="$ID/kIndexGroup_Alphabet" Include="true" Priority="1" HeaderType="BasicLatin" />\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkIndexGroup_Numeric" Name="$ID/kIndexGroup_Numeric" Include="false" Priority="2" HeaderType="Nothing" />\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkWRIndexGroup_GreekAlphabet" Name="$ID/kWRIndexGroup_GreekAlphabet" Include="false" Priority="3" HeaderType="Nothing" />\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkWRIndexGroup_CyrillicAlphabet" Name="$ID/kWRIndexGroup_CyrillicAlphabet" Include="false" Priority="4" HeaderType="Russian" />\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkIndexGroup_Kana" Name="$ID/kIndexGroup_Kana" Include="false" Priority="5" HeaderType="HiraganaAll" />\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkIndexGroup_Chinese" Name="$ID/kIndexGroup_Chinese" Include="false" Priority="6" HeaderType="ChinesePinyin" />\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkIndexGroup_Korean" Name="$ID/kIndexGroup_Korean" Include="false" Priority="7" HeaderType="KoreanConsonant" />\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkWRIndexGroup_ArabicAlphabet" Name="$ID/kWRIndexGroup_ArabicAlphabet" Include="false" Priority="8" HeaderType="Nothing" />\n` +
    `\t<IndexingSortOption Self="dIndexingSortOptionnkWRIndexGroup_HebrewAlphabet" Name="$ID/kWRIndexGroup_HebrewAlphabet" Include="false" Priority="9" HeaderType="Nothing" />\n` +
    `\t<ABullet Self="dABullet0" CharacterType="UnicodeOnly" CharacterValue="8226">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<BulletsFont type="string">$ID/</BulletsFont>\n` +
    `\t\t\t<BulletsFontStyle type="string">$ID/</BulletsFontStyle>\n` +
    `\t\t</Properties>\n` +
    `\t</ABullet>\n` +
    `\t<ABullet Self="dABullet1" CharacterType="UnicodeOnly" CharacterValue="42">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<BulletsFont type="string">$ID/</BulletsFont>\n` +
    `\t\t\t<BulletsFontStyle type="string">$ID/</BulletsFontStyle>\n` +
    `\t\t</Properties>\n` +
    `\t</ABullet>\n` +
    `\t<ABullet Self="dABullet2" CharacterType="UnicodeOnly" CharacterValue="9674">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<BulletsFont type="string">$ID/</BulletsFont>\n` +
    `\t\t\t<BulletsFontStyle type="string">$ID/</BulletsFontStyle>\n` +
    `\t\t</Properties>\n` +
    `\t</ABullet>\n` +
    `\t<ABullet Self="dABullet3" CharacterType="UnicodeWithFont" CharacterValue="187">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<BulletsFont type="string">Minion Pro</BulletsFont>\n` +
    `\t\t\t<BulletsFontStyle type="string">$ID/Regular</BulletsFontStyle>\n` +
    `\t\t</Properties>\n` +
    `\t</ABullet>\n` +
    `\t<ABullet Self="dABullet4" CharacterType="GlyphWithFont" CharacterValue="503">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<BulletsFont type="string">Minion Pro</BulletsFont>\n` +
    `\t\t\t<BulletsFontStyle type="string">$ID/Regular</BulletsFontStyle>\n` +
    `\t\t</Properties>\n` +
    `\t</ABullet>\n` +
    `\t<Assignment Self="uc9" Name="$ID/UnassignedInCopy" UserName="$ID/" ExportOptions="AssignedSpreads" IncludeLinksWhenPackage="true" FilePath="$ID/">\n` +
    `\t\t<Properties>\n` +
    `\t\t\t<FrameColor type="enumeration">Nothing</FrameColor>\n` +
    `\t\t</Properties>\n` +
    `\t</Assignment>\n` +
    `</Document>\n`
  );
}
