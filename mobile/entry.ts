import type { Source } from "../src/zero-protocol/cast";
import { Game } from "../src/zero-protocol/game";

/** Put in the page by build.mjs: fetches a packed file, or unwraps one it carries. */
declare const ZP_GET: Source;

const status = document.getElementById("status")!;
Game.load(document.getElementById("game")!, ZP_GET)
  .then((game) => {
    status.remove();
    Object.assign(window, { zeroProtocol: game });
  })
  .catch((error: unknown) => {
    console.error(error);
    document.getElementById("say")!.textContent = "Zero Protocol could not start. Check your connection and reload, or update your browser if it keeps happening.";
  });
