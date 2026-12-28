f='packages/finder/modules/finder-device/android/src/main/java/cloud/temestudo/finder/ViewingActivity.kt'
s=open(f).read()
a='        var dark = false\n        val from = playback.positionMs\n'
assert s.count(a)==1
s=s.replace(a,'        var dark = false\n        val picture = PictureWatch()\n        val from = playback.positionMs\n')
a='            if (dark && media.currentPosition - from in 0..UNSEEN_MS)'
assert s.count(a)==1
s=s.replace(a,'            if (dark && !picture.shown && media.currentPosition - from in 0..UNSEEN_MS)')
a='        val picture = PictureWatch()\n        val promised'
assert s.count(a)==1
s=s.replace(a,'        val promised')
open(f,'w').write(s)
