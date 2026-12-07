import type { CSSProperties } from "react";
import s from "./Icon.module.css";

/** vuesax outline icons exported from the Figma "Icons" page (public/icons/nav). */
export type IconName = "home-2" | "bag-2" | "people" | "activity" | "setting-2" | "message-text" | "brush" | "scissor" | "add" | "more" | "ruler" | "wallet" | "calendar" | "arrow-down" | "arrow-right" | "truck" | "search-normal" | "filter" | "notification" | "user" | "shop" | "setting-4" | "global" | "shield-tick" | "monitor" | "mobile" | "tick-circle" | "link" | "lock";

/**
 * A decorative icon drawn in the current text colour, so active, hover and
 * disabled states follow the surrounding text. The SVG file is used as a mask
 * and is left exactly as exported. Give the parent an accessible label.
 */
export function Icon({ name, size = 24, className }: { name: IconName; size?: number; className?: string }) {
  const url = `url(/icons/nav/${name}.svg)`;
  const style = { width: size, height: size, WebkitMaskImage: url, maskImage: url } as CSSProperties;
  return <span aria-hidden="true" className={`${s.icon} ${className ?? ""}`} style={style} />;
}
