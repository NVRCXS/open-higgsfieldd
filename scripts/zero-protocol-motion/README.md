# Zero Protocol motion

Builds `public/zero-protocol/cast/motion.zpc`, the captured movement every
character shares. The game ships the built file; run this only to change which
recordings are used (`build.py`).

The recordings come from the CMU Graphics Lab Motion Capture Database
(mocap.cs.cmu.edu), created with funding from NSF EIA-0196217, and are free to
use in commercial projects. They are not kept in this repository:

    git clone --depth 1 https://github.com/una-dinosauria/cmu-mocap
    python build.py <cmu-mocap> ../../public/zero-protocol/cast/hero.zpc ../../public/zero-protocol/cast/motion.zpc
    node --experimental-strip-types ../zero-protocol-cast/squeeze.mjs ../../public/zero-protocol/cast/motion.zpc

Needs Python 3 and numpy.
