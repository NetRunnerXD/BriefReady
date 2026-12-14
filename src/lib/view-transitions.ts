/**
 * Navigation transition types. Pass one to `router.push(href, { transitionTypes })` or a
 * `<Link transitionTypes>`; the matching `<ViewTransition>` wrappers and the CSS in
 * globals.css turn it into an animation.
 */
export const TO_WORKSPACE = ["to-workspace"];

/** Remembers where the pointer was, so the workspace reveal can grow from that spot. */
export function rememberRevealOrigin(x: number, y: number) {
  const root = document.documentElement.style;
  root.setProperty("--vt-x", `${Math.round(x)}px`);
  root.setProperty("--vt-y", `${Math.round(y)}px`);
  // The same point measured from the top of the page, for the landing page snapshot.
  root.setProperty("--vt-page-x", `${Math.round(x + window.scrollX)}px`);
  root.setProperty("--vt-page-y", `${Math.round(y + window.scrollY)}px`);
}
