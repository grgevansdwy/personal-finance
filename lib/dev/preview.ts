/**
 * The local design preview (/dev/screens/...) shows real components with made-up data
 * so layouts can be screenshotted at phone/iPad/desktop sizes without signing in.
 * It only exists on a development server.
 */
export const DEV_PREVIEW_PREFIX = "/dev/";

export function isDevPreviewPath(path: string, nodeEnv: string | undefined): boolean {
  return nodeEnv === "development" && path.startsWith(DEV_PREVIEW_PREFIX);
}
