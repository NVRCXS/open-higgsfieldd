"use client";

import { useEffect, useRef, useState } from "react";

export function ZeroProtocol() {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let game: { dispose(): void } | undefined;
    let gone = false;
    /* Loaded on demand: Three.js never reaches the studio's bundle. */
    import("./game")
      .then(({ Game }) => {
        if (gone || !host.current) return;
        game = new Game(host.current);
        /* Tuning handle: zeroProtocol.helicopters[0].flight.radius = 60 */
        Object.assign(window, { zeroProtocol: game });
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      game?.dispose();
    };
  }, []);

  return (
    <main ref={host}>
      {failed && <p style={{ padding: 24, color: "#eef4f1" }}>Zero Protocol could not start 3D graphics. Check that WebGL is enabled, then reload.</p>}
    </main>
  );
}
