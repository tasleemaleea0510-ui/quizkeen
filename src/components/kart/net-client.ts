import { createClient } from "@/lib/supabase/client";

/**
 * The one browser Supabase client the race uses.
 *
 * The race was written against its own Lovable project; here it shares the app's
 * client so a signed-in student's session is already there and the room channel
 * lives on the same project as everything else. It is created lazily because the
 * race is a client-only screen: constructing a browser client during a server
 * render would read a cookie jar that does not exist.
 */
let client: ReturnType<typeof createClient> | null = null;

export function raceSupabase() {
  if (!client) client = createClient();
  return client;
}
