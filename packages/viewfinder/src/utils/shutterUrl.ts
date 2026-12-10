/**
 * Shutter's address for the pages that call it directly (user settings,
 * API tokens). Set VITE_SHUTTER_API_URL to point Viewfinder at another
 * Shutter, as a live check on a private server does (#33); the default is the
 * local one, as before.
 */
export const SHUTTER_API_URL: string =
  import.meta.env.VITE_SHUTTER_API_URL || "http://localhost:3004";
