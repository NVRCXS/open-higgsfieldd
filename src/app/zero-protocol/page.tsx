import type { Metadata, Viewport } from "next";

import { STUDIO_BG } from "@/site";
import { ZeroProtocol } from "@/zero-protocol/zero-protocol";

export const metadata: Metadata = {
  title: "Zero Protocol",
  description: "A rooftop action game for phones and desktop: motion-captured martial arts, throws and bullet time across ten rounds.",
  alternates: { canonical: "/zero-protocol" },
};

export const viewport: Viewport = { colorScheme: "dark", themeColor: STUDIO_BG, viewportFit: "cover" };

export default function ZeroProtocolPage() {
  return <ZeroProtocol />;
}
