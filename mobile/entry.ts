import { Game } from "../src/zero-protocol/game";

/** Filled in by build.mjs: each character's packed file, as base64. */
declare const ZP_CAST: Record<string, string>;

const host = document.getElementById("game")!;
const status = document.getElementById("status")!;
Game.load(host, async (role) => Uint8Array.from(atob(ZP_CAST[role]), (c) => c.charCodeAt(0)).buffer)
  .then((game) => {
    status.remove();
    Object.assign(window, { zeroProtocol: game });
  })
  .catch((error: unknown) => {
    console.error(error);
    status.textContent = "Zero Protocol could not start 3D graphics. Update your phone's browser component, then reopen it.";
  });
