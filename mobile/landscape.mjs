/* Locks the generated native projects to landscape and hides the system bars.
   Safe to run again after every `cap sync`. */
import { readFile, writeFile } from "node:fs/promises";

async function edit(path, change) {
  const url = new URL(path, import.meta.url);
  const before = await readFile(url, "utf8").catch(() => null);
  if (before === null) return;
  const after = change(before);
  if (after !== before) await writeFile(url, after);
  console.log(`${path}: ${after === before ? "already set" : "updated"}`);
}

await edit("android/app/src/main/AndroidManifest.xml", (xml) =>
  xml.includes("android:screenOrientation") ? xml : xml.replace('android:name=".MainActivity"', 'android:name=".MainActivity"\n            android:screenOrientation="sensorLandscape"'));

await edit("android/app/src/main/java/com/zeroprotocol/game/MainActivity.java", () => `package com.zeroprotocol.game;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) return;
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.systemBars());
    }
}
`);

await edit("ios/App/App/Info.plist", (plist) =>
  plist
    .replace(/\s*<string>UIInterfaceOrientationPortrait(UpsideDown)?<\/string>/g, "")
    .replace("<dict>", plist.includes("UIStatusBarHidden") ? "<dict>" : "<dict>\n\t<key>UIStatusBarHidden</key>\n\t<true/>\n\t<key>UIRequiresFullScreen</key>\n\t<true/>"));
