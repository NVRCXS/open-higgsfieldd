import { Game } from "../src/zero-protocol/game";

const host = document.getElementById("game")!;
try {
  Object.assign(window, { zeroProtocol: new Game(host) });
} catch (error) {
  console.error(error);
  host.textContent = "Zero Protocol could not start 3D graphics. Update your phone's browser component, then reopen the app.";
}
