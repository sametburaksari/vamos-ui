// Public API of @vamos-ui/react/blocks — layer 1 (plain components, server-compatible, no zod).
// Schema: @vamos-ui/react/blocks/schema · Renderer: @vamos-ui/react/render.

export { Section, Container, SkipLink, sectionThemeAttributes, accentForeground, type SectionProps, type ContainerProps, type ContainerSize, type SkipLinkProps } from "./section";
export { SectionHeader, type SectionHeaderProps } from "./section-header";
export { BlockHeading, renderEmphasis, type BlockHeadingProps, type BlockHeadingSize } from "./block-heading";
export { BlockImage, type BlockImageProps, type ImageAspect } from "./block-image";
export { BlockLink, type BlockLinkProps } from "./block-link";
export { RichText, renderInline, renderRichBlocks, type RichTextProps, type RichTextRenderOptions } from "./rich-text";
export { JsonLd, mergeJsonLd, serializeJsonLd, type JsonLdProps, type JsonLdNode } from "./json-ld";
export { createBlocks, fieldAttrs, type CreateBlocksOptions, type BoundBlocks } from "./create-blocks";
export { blockLabels, blockLabelsTr, blockLabelsDe, blockLabelsFr, blockLabelsEs, blockLabelsAr, blockText, type BlockLabels } from "./labels";
export type { BlockAdapters, BlockBaseProps, BlockComponentProps, BlockRuntime, ImageData, LinkData } from "./types";

// Pure helpers (no zod) re-exported for components
export { parseEmphasis, stripEmphasis, type EmphasisPart } from "./schema/emphasis";
export { sanitizeHref, isExternalUrl, linkKindOf } from "./schema/safety";
export { sanitizeHtml, type SanitizeHtmlOptions } from "./schema/sanitize-html";
export { pickLocale, type Localized } from "./schema/localized";
export { richToText, richFromText, countWords } from "./schema/rich-doc";
export type { BlockTheme, ImageRef, LinkRef, CtaRef, CtaStyle, BlockNode, VamosDoc, PageDoc, OpeningHours, MoneyValue, AddressValue, SocialLink } from "./schema/types";
export type { RichDoc, RichBlock, RichInline, RichMark } from "./schema/rich-doc";

// Site blocks · registry 1 (definitions with zod live in ./site/registry-1.ts — server/admin only)
export { AnnouncementBar, type AnnouncementBarProps, type AnnouncementVariant, type AnnouncementTone } from "./site/announcement-bar";
export { Navbar, formatSitePhone, type NavbarProps, type NavbarVariant, type NavbarItem, type NavbarLink, type NavbarLocale } from "./site/navbar";
export { Hero, type HeroProps, type HeroVariant } from "./site/hero";
export { FeatureGrid, type FeatureGridProps, type FeatureGridVariant, type FeatureItem } from "./site/feature-grid";
export { LogoStrip, type LogoStripProps, type LogoStripVariant, type LogoItem } from "./site/logo-strip";
export { StatsBand, type StatsBandProps, type StatsBandVariant, type StatItem } from "./site/stats-band";
export { PageIntro, breadcrumbJsonLd, type PageIntroProps, type PageIntroVariant, type PageIntroCrumb } from "./site/page-intro";
export { RichTextSection, type RichTextSectionProps, type RichTextSectionVariant } from "./site/rich-text-section";
export { MediaText, videoEmbedUrl, type MediaTextProps, type MediaTextVariant, type MediaTextVideo } from "./site/media-text";
export { Cta, waLink, type CtaProps, type CtaVariant, type CtaBookingConfig } from "./site/cta";
export { Faq, faqJsonLd, type FaqProps, type FaqVariant, type FaqItem } from "./site/faq";
export { Steps, type StepsProps, type StepsVariant, type StepsItem } from "./site/process";
export { site1Labels, site1LabelsTr, type Site1Labels, type SiteCta, type SiteMeta, type SiteImage } from "./site/_kit-1";

// Site blocks · registry 2 (definitions with zod live in ./site/registry-2.ts — server/admin only)
export { PricingTable, type PricingTableProps, type PricingVariant, type PricingBilling, type PricingPlan, type PricingFeature } from "./site/pricing-table";
export { ComparisonTable, type ComparisonTableProps, type ComparisonVariant, type ComparisonColumn, type ComparisonGroup, type ComparisonRow, type ComparisonValue } from "./site/comparison-table";
export { Testimonials, RatingStars, REVIEW_SOURCE_NAMES, type TestimonialsProps, type TestimonialsVariant, type TestimonialItem, type ReviewSummary, type ReviewSource } from "./site/testimonials";
export { Team, type TeamProps, type TeamVariant, type TeamMember } from "./site/team";
export { BlogList, BlogListSkeleton, type BlogListProps, type BlogListVariant, type PostSummary, type BlogPagination } from "./site/blog-list";
export { ArticleLayout, shareUrl, type ArticleLayoutProps, type ArticleVariant, type ArticlePost, type ArticleAuthor, type ShareTarget } from "./site/article-layout";
export { ContactForm, type ContactFormProps, type ContactFormVariant, type ContactInfo } from "./site/contact-form";
export { MapHours, HoursTable, directionsUrl, mapEmbedUrl, localBusinessJsonLd, type MapHoursProps, type MapHoursVariant, type Branch, type DirectionsProvider, type BusinessType, type HoursDisplay } from "./site/map-hours";
export { MenuList, menuJsonLd, ALLERGENS, MENU_TAGS, type MenuListProps, type MenuVariant, type MenuCategory, type MenuItem, type MenuPrice, type MenuTag, type Allergen } from "./site/menu-list";
export { GallerySection, type GallerySectionProps, type GalleryVariant, type GalleryImage, type GallerySpan } from "./site/gallery-section";
export { ConsentBanner, ConsentDefaults, type ConsentBannerProps, type ConsentVariant } from "./site/consent-banner";
export { ContactDock, type ContactDockProps, type ContactDockVariant, type DockAction, type MessagingProvider } from "./site/contact-dock";
export { EmbedFacade, type EmbedFacadeProps } from "./site/embed-facade";
export { Footer, footerJsonLd, type FooterProps, type FooterVariant } from "./site/footer";
export { NotFound, type NotFoundProps, type NotFoundVariant, type NotFoundKind } from "./site/not-found";
// Shared modules: opening hours, consent, form contract, brand marks, labels
export { isOpenAt, hoursStatus, hoursOn, weekRows, summarizeHours, orderedWeek, weekStartOf, weekdayName, formatTime, formatRange, zonedMoment, openingHoursJsonLd, describeStatus, timeVars, type OpenStatus, type OpenState, type WeekRow, type DayHours, type ZonedMoment, type Weekday, type TimeRange } from "./site/shared/opening-hours";
export { OpenNow, type OpenNowProps } from "./site/shared/open-now";
export { ConsentGate, type ConsentGateProps } from "./site/shared/consent-gate";
export { ConsentSettingsButton } from "./site/shared/consent-island";
export { getConsent, onConsent, readConsent, writeConsent, parseConsent, openConsentPreferences, consentDefaultsScript, consentModeSignals, CONSENT_COOKIE, CONSENT_EVENT, CONSENT_OPEN_EVENT, CONSENT_CATEGORIES, type ConsentCategory, type ConsentRecord, type ConsentChoices } from "./site/shared/consent";
export { Analytics, type AnalyticsProps } from "./site/analytics";
export { trackEvent, startAnalytics, checkAnalyticsConfig, parseTrack, LEAD_EVENT, type AnalyticsConfig, type SiteEvent } from "./site/shared/analytics";
export { validateContactForm, isSpam, contactFieldLabel, HONEYPOT_FIELD, TIMESTAMP_FIELD, PRIVACY_FIELD, MARKETING_FIELD, FORM_FIELD, NOTICE_FIELD, SENT_PARAM, type ContactFieldConfig, type ContactFieldName, type SiteFormState, type SiteFormAction, type ContactValidation } from "./site/shared/site-form";
export { BrandIcon, BRAND_NAMES, type BrandName, type BrandIconProps } from "./site/shared/brand-icons";
export { site2Labels, site2LabelsTr, site2LabelsDe, site2LabelsFr, site2LabelsEs, site2LabelsAr, type Site2Labels, type Site2BlockLabels } from "./site/shared/labels-2";

// News / magazine blocks: post cards, lead grid, category modules, tabs, ticker, ads, sidebar, masthead
export { PostCard, type PostCardProps, type PostCardVariant, type PostCardSize } from "./site/post-card";
export { FeaturedPosts, PostBlock, PostLayout, type PostLayoutProps, type FeaturedPostsProps, type FeaturedPostsLayout, type PostBlockProps, type PostBlockLayout } from "./site/post-modules";
export { PostTabs, type PostTabsProps, type PostTab } from "./site/post-tabs";
export { NewsTicker, type NewsTickerProps, type NewsTickerItem } from "./site/news-ticker";
export { NewsPagination, newsPageHref, type NewsPaginationProps } from "./site/news-pagination";
export { AdSlot, type AdSlotProps } from "./site/ad-slot";
export { NewsColumns, SidebarWidget, FollowCounts, PopularPosts, RecentComments, CategoryCounts, type NewsColumnsProps, type SidebarWidgetProps, type FollowCountsProps, type FollowAccount, type PopularPostsProps, type RecentCommentsProps, type RecentComment, type CategoryCountsProps, type CategoryCount } from "./site/news-widgets";
export { NewsTopBar, NewsHeader, type NewsTopBarProps, type NewsHeaderProps, type NewsNavItem, type NewsMegaSection, type WeatherData, type WeatherCondition } from "./site/news-masthead";
export { AuthDialog, type AuthDialogProps, type AuthView, type AuthSignInData } from "./site/auth-dialog";
export { PostMeta, CategoryBadge, ModuleHeading, NewsDate, newsArticleJsonLd, newsItemListJsonLd, AD_SIZES, type NewsPost, type PostMetaFields, type PostMetaProps, type CategoryBadgeProps, type ModuleHeadingProps, type NewsJsonLdOptions, type AdSize } from "./site/shared/news";
export { newsLabels, newsLabelsTr, newsText, type NewsLabels, type NewsBlockLabels } from "./site/shared/labels-news";

// Site shell: locale switch, inner pages and a scoped accent for whole-site blocks
export { SiteShell, SiteShellPage, SiteShellLocale, SiteShellLink, useSiteShell, type SiteShellProps, type SiteShellPageProps, type SiteShellLocaleProps, type SiteShellLinkProps, type SiteShellContextValue } from "./site/site-shell";
export { siteAccent, siteAccentCss, siteAccentKey, isBuiltInAccent, BUILT_IN_SITE_ACCENTS, SITE_TEXT_CONTRAST, type SiteAccentPalette, type SiteAccentOptions } from "./site/shared/site-accent";
export { sitePageHref, siteLocaleHref, parseSiteHref, readSiteLocation, writeSiteLocation, type SiteRouting, type SiteLocation, type SiteRouteParams } from "./site/shared/site-routing";

// Commerce and reviews: star rating, review score box, product card and grid (styles/commerce.css)
export { StarRating, StarRatingInput, type StarRatingProps, type StarRatingInputProps, type StarRatingSize } from "./site/star-rating";
export { ReviewScore, reviewJsonLd, type ReviewScoreProps, type ReviewCriterion, type ReviewedItem, type ReviewJsonLdInput } from "./site/review-score";
export { ProductCard, productJsonLd, discountPercent, type ProductCardProps, type ProductCardData, type ProductSwatch, type ProductJsonLdOptions } from "./site/product-card";
export { ProductGrid, productListJsonLd, type ProductGridProps, type ProductGridVariant, type ProductGridColumns } from "./site/product-grid";
export { commerceLabels, commerceLabelsTr, commerceLabelsDe, commerceLabelsFr, commerceLabelsEs, commerceLabelsAr, commerceText, type CommerceLabels, type CommerceBlockLabels } from "./site/shared/labels-commerce";

// Layout & widget blocks: container, columns, column + widgets (definitions with zod live in
// ./site/registry-layout.ts — server/admin only; html-embed is opt-in there)
export { LayoutContainer, LayoutColumns, LayoutColumn, WidgetFrame, columnTemplate, COLUMN_RATIOS, type LayoutContainerProps, type LayoutColumnsProps, type LayoutColumnProps, type WidgetFrameProps, type LayoutKind, type LayoutGap, type LayoutAlign, type LayoutJustify, type LayoutWidth, type LayoutMinHeight, type LayoutTag, type ResponsiveCount, type ColumnRatio } from "./site/layout";
export { ButtonWidget, ImageWidget, SpacerWidget, VideoWidget, MapEmbedWidget, IconListWidget, IconBoxWidget, TabsWidget, AccordionWidget, CounterWidget, ProgressWidget, TestimonialWidget, SocialIconsWidget, HtmlEmbedWidget, videoPlayerUrl, mapWidgetUrls, type WidgetProps, type WidgetAlign, type TitleTag, type ButtonWidgetProps, type ImageWidgetProps, type SpacerWidgetProps, type VideoSource, type VideoWidgetProps, type MapEmbedWidgetProps, type IconListItem, type IconListWidgetProps, type IconBoxWidgetProps, type TabsWidgetItem, type TabsWidgetProps, type AccordionWidgetItem, type AccordionWidgetProps, type CounterWidgetProps, type ProgressWidgetItem, type ProgressWidgetProps, type TestimonialWidgetProps, type SocialIconsWidgetProps, type HtmlEmbedWidgetProps } from "./site/layout-widgets";
export { LayoutTabs, type LayoutTabsProps, type LayoutTabsItem } from "./site/layout-tabs";
export { siteLabelsFor, type BlockLabelsResolver } from "./site/shared/labels-locale";
export { layoutLabels, layoutLabelsTr, layoutText, type LayoutLabels, type LayoutBlockLabels } from "./site/shared/labels-layout";
