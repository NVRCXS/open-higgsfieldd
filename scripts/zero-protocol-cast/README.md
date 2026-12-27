# Zero Protocol cast

Builds the five characters in `public/zero-protocol/cast/`. The game ships the
built files; run this only to change how someone looks (`cast.py`).

Source data is MakeHuman's base mesh, targets, skins, hair and clothes, all
released as CC0 1.0. It is not kept in this repository:

    git clone --depth 1 https://github.com/makehumancommunity/makehuman
    # and unzip makehuman_system_assets_cc0.zip from
    # https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/

Then, with Python 3, numpy and Pillow:

    npm install
    python build.py <makehuman> <assets> out
    node simplify.mjs out ../../public/zero-protocol/cast
    node --experimental-strip-types squeeze.mjs ../../public/zero-protocol/cast/*.zpc
