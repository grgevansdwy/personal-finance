/** Bump when there's a new "what's new" intro to show once. */
export const INTRO_VERSION = 1;

/** Show the intro to people other than the app owner who haven't dismissed this version. */
export function shouldShowIntro(seen: number | null | undefined, isOwner: boolean): boolean {
  return !isOwner && (seen ?? 0) < INTRO_VERSION;
}
