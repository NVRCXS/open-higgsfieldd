"use client";

import { useEffect, useRef, useState } from "react";

export function ZeroProtocol() {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let game: { dispose(): void } | undefined;
    let gone = false;
    /* Loaded on demand: Three.js never reaches the studio's bundle. */
    import("./game")
      .then(async ({ Game }) => {
        if (gone || !host.current) return;
        const loaded = await Game.load(host.current, async (role) => {
          const response = await fetch(`/zero-protocol/cast/${role}.zpc`);
          if (!response.ok) throw new Error(`${role}: ${response.status}`);
          return response.arrayBuffer();
        });
        /* Left while the cast was still on its way. */
        if (gone) return loaded.dispose();
        game = loaded;
        setStatus("ready");
        /* Handle for the console and the browser checks. */
        Object.assign(window, { zeroProtocol: game });
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!gone) setStatus("failed");
      });
    return () => {
      gone = true;
      game?.dispose();
    };
  }, []);

  return (
    <main ref={host}>
      {status !== "ready" && (
        <p role="status" style={{ padding: 24, color: "#f3ede2" }}>
          {status === "loading" ? "Loading Zero Protocol" : "Zero Protocol could not start. Check your connection and that WebGL is enabled, then reload."}
        </p>
      )}
    </main>
  );
}
