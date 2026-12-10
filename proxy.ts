import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/safe-next";

// Uppdaterar sessionscookies och skyddar /app, /admin och /oauth. /login, /auth och /cal är öppna.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list) {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // getClaims förnyar sessionen vid behov och verifierar JWT:n lokalt när projektet har asymmetriska nycklar.
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // En app som loggar in: efter inloggningen ska man tillbaka till samtycket.
    const next = request.nextUrl.pathname.startsWith("/oauth/") ? safeNext(`${request.nextUrl.pathname}${request.nextUrl.search}`) : null;
    url.search = next ? `?next=${encodeURIComponent(next)}` : "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = { matcher: ["/app/:path*", "/admin/:path*", "/oauth/:path*"] };
