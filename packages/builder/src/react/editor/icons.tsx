"use client";
// Small stroke icons for the editor chrome (24×24 grid, currentColor, 1.75 stroke), drawn here so
// the builder needs no icon dependency of its own. Decorative: always aria-hidden.

import * as React from "react";

type IconProps = React.SVGProps<SVGSVGElement>;

function make(name: string, body: React.ReactNode) {
  const Icon = (props: IconProps) => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" data-icon={name} {...props}>
      {body}
    </svg>
  );
  Icon.displayName = `Icon(${name})`;
  return Icon;
}

export const IconArrowLeft = make("arrow-left", <path d="M19 12H5m6-6-6 6 6 6" />);
export const IconUndo = make("undo", <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />);
export const IconRedo = make("redo", <path d="m15 14 5-5-5-5m5 5H9.5a5.5 5.5 0 0 0 0 11H13" />);
export const IconDesktop = make("desktop", <><rect x="2.5" y="4" width="19" height="12.5" rx="1.5" /><path d="M8.5 20h7M12 16.5V20" /></>);
export const IconTablet = make("tablet", <><rect x="5" y="2.5" width="14" height="19" rx="2" /><path d="M11 18.5h2" /></>);
export const IconMobile = make("mobile", <><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18.5h2" /></>);
export const IconEye = make("eye", <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.75" /></>);
export const IconEyeOff = make("eye-off", <><path d="M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.3M6.4 6.4C3.9 8.1 2.5 12 2.5 12S6 18.5 12 18.5c1.8 0 3.3-.6 4.6-1.4" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" /></>);
export const IconHistory = make("history", <><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" /><path d="M3.5 3.5v5h5M12 7.5V12l3 2" /></>);
export const IconChevronDown = make("chevron-down", <path d="m6 9 6 6 6-6" />);
export const IconChevronRight = make("chevron-right", <path d="m9 6 6 6-6 6" />);
export const IconPlus = make("plus", <path d="M12 5v14M5 12h14" />);
export const IconTrash = make("trash", <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5" />);
export const IconCopy = make("copy", <><rect x="8.5" y="8.5" width="12" height="12" rx="2" /><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3" /></>);
export const IconGrip = make("grip", <><circle cx="9" cy="6" r=".9" fill="currentColor" /><circle cx="15" cy="6" r=".9" fill="currentColor" /><circle cx="9" cy="12" r=".9" fill="currentColor" /><circle cx="15" cy="12" r=".9" fill="currentColor" /><circle cx="9" cy="18" r=".9" fill="currentColor" /><circle cx="15" cy="18" r=".9" fill="currentColor" /></>);
export const IconArrowUp = make("arrow-up", <path d="M12 19V5m-6 6 6-6 6 6" />);
export const IconArrowDown = make("arrow-down", <path d="M12 5v14m6-6-6 6-6-6" />);
export const IconCornerUp = make("corner-up", <path d="M9 14 4 9l5-5M4 9h9a7 7 0 0 1 7 7v4" />);
export const IconMore = make("more", <><circle cx="5.5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="18.5" cy="12" r="1" fill="currentColor" /></>);
export const IconSearch = make("search", <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4" /></>);
export const IconLayers = make("layers", <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" /></>);
export const IconGrid = make("grid", <><rect x="3.5" y="3.5" width="7" height="7" rx="1.2" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.2" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.2" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.2" /></>);
export const IconBookmark = make("bookmark", <path d="M6.5 3.5h11v17l-5.5-4-5.5 4v-17Z" />);
export const IconFile = make("file", <><path d="M14 3.5H6.5v17h11V7L14 3.5Z" /><path d="M14 3.5V7h3.5M9 12h6M9 15.5h6" /></>);
export const IconAlert = make("alert", <><path d="M12 3.5 2.5 20h19L12 3.5Z" /><path d="M12 10v4.5M12 17.2v.1" /></>);
export const IconCheck = make("check", <path d="m5 12.5 4.5 4.5L19 7.5" />);
export const IconCloud = make("cloud", <path d="M7 18.5a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.6a4.5 4.5 0 0 1-.5 8.9H7Z" />);
export const IconLink = make("link", <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />);
export const IconExternal = make("external", <path d="M14 4.5h5.5V10M19.5 4.5 11 13M18 14v5.5H4.5V6H10" />);
export const IconClose = make("close", <path d="M6 6l12 12M18 6 6 18" />);
export const IconImage = make("image", <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m20.5 16-4.5-4.5L7 19.5" /></>);
export const IconBox = make("box", <rect x="3.5" y="5" width="17" height="14" rx="2" />);
export const IconColumns = make("columns", <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M12 5v14" /></>);
export const IconType = make("type", <path d="M5 7V5h14v2M12 5v14M9 19h6" />);
export const IconText = make("text", <path d="M4 6.5h16M4 11h16M4 15.5h10" />);
export const IconList = make("list", <><path d="M9 6.5h11M9 12h11M9 17.5h11" /><circle cx="4.75" cy="6.5" r=".9" fill="currentColor" /><circle cx="4.75" cy="12" r=".9" fill="currentColor" /><circle cx="4.75" cy="17.5" r=".9" fill="currentColor" /></>);
export const IconQuote = make("quote", <path d="M9.5 7.5H5.5v5h4v-5Zm0 5c0 2.5-1.5 4-4 4.5M18.5 7.5h-4v5h4v-5Zm0 5c0 2.5-1.5 4-4 4.5" />);
export const IconMinus = make("minus", <path d="M5 12h14" />);
export const IconStar = make("star", <path d="m12 3.8 2.5 5.1 5.6.8-4 4 1 5.5-5.1-2.6-5 2.6 1-5.5-4.1-4 5.6-.8L12 3.8Z" />);
export const IconMegaphone = make("megaphone", <path d="M4 10v4h3l6 4V6l-6 4H4ZM16.5 9a4 4 0 0 1 0 6" />);
export const IconPin = make("pin", <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></>);
export const IconPen = make("pen", <path d="M4 20h4L19.5 8.5a2.8 2.8 0 0 0-4-4L4 16v4Z" />);
export const IconCode = make("code", <path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5" />);
export const IconForm = make("form", <><rect x="3.5" y="4.5" width="17" height="5" rx="1.2" /><rect x="3.5" y="13" width="17" height="5" rx="1.2" /></>);
export const IconGlobe = make("globe", <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5S9.5 6.1 12 3.5Z" /></>);
export const IconCalendar = make("calendar", <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>);
export const IconKeyboard = make("keyboard", <><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></>);
export const IconZoomIn = make("zoom-in", <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4M11 8.5v5M8.5 11h5" /></>);
export const IconZoomOut = make("zoom-out", <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4M8.5 11h5" /></>);

/** An icon per inserter category (block definitions name lucide icons we do not ship). */
export const CATEGORY_ICONS: Record<string, (p: IconProps) => React.ReactElement> = {
  layout: IconColumns,
  text: IconType,
  content: IconText,
  media: IconImage,
  intro: IconBox,
  proof: IconStar,
  conversion: IconMegaphone,
  form: IconForm,
  local: IconPin,
  blog: IconPen,
  embed: IconCode,
  site: IconGlobe,
};

/** Icon for a block type: a few specific ones, else its category. */
export function iconForType(type: string, category?: string): (p: IconProps) => React.ReactElement {
  switch (type) {
    case "container":
      return IconBox;
    case "columns":
    case "column":
      return IconColumns;
    case "heading":
      return IconType;
    case "paragraph":
      return IconText;
    case "list":
    case "icon-list":
      return IconList;
    case "quote":
    case "testimonial":
      return IconQuote;
    case "divider":
    case "spacer":
      return IconMinus;
    case "image":
      return IconImage;
    case "button":
      return IconLink;
    case "global-section":
    case "editor-global-section":
      return IconBookmark;
    default:
      return CATEGORY_ICONS[category ?? ""] ?? IconBox;
  }
}
