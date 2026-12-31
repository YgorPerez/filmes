#!/usr/bin/env bash
# The engine's own tests of the Motor's patches (internal/media), in parts that CI
# runs side by side. Every test belongs to one part.
#   engine-tests.sh <part>   prints the expression of a part, for go test -run
#   engine-tests.sh check    in the patched engine: fails for a test of no part, or of two
set -euo pipefail
all='^TestSessionRead|^TestDemand|^TestPriority|Named$'
# On Linux and Windows.
picture='^TestDemand(PictureEnd|ToTheEnd|Last|Whole|Cut|Reject)'
voices='^TestDemand(Voice|MP4|NotWritten|Sweep|Room|Unheard)'
text='^TestDemand(Text|DroppedSource|List|Short|Serves|RefusalNamed|Head)|^TestSessionRead(Head|Fonts|ComesBack)|^TestPriority(SharedOpening|SubtitleEndsWithSession)'
# On Linux only.
rest='^TestDemand(Boundaries|CacheReturn|CachedSeek|ChangedSource|DiskFull|CrowdedOpening|EndedProducer|FullBuffer|HalfRemoved|InUse|LateFallback|LeftSegmentStops|Lifecycle|LinksStay|LostInput|MapsAndTimeline|Named|NeverReconnects|RestartPackets|RetryJoins|SeekAndBudget|ShutdownWaits|SlowSeek|ThreeReaders|TimeoutClassification|Yield|YieldsPlace)$|^Test(SubtitleRequestsNamed)$|^TestPriority(HeldReaderIsNoCrowd|HeldSubtitle|HeldSubtitleReadAgain|HeldSubtitleTwoAudios|LateReaderIsNoCrowd|LateReaderIsNoFailure|LeftSegment|OpeningHolds|RelayHolds|SegmentRequestHolds|SpareHoldsLast|SpareSegment|SubtitleDeadline|SubtitleFailureLogged|SubtitleMovedOn|SubtitleOtherSession|SubtitleProgress|SubtitleRetryJoins|SubtitleSlowFilm|SubtitleThirdTrack)$|^TestSessionRead(AnswersFirst|Backpressure|Budget|Cancel|Capability|ConfiguredCache|Disconnect|LateFailure|PlayerNeverWaits|ProbeLifetime|RejectsUncertainResponse|Relay|RetryWaiters|StalledProbe|Truncated)$'
case ${1:-} in
  all | picture | voices | text | rest) echo "${!1}" ;;
  check)
    go test -list "$all" ./internal/media | grep '^Test' | {
      failed=0
      while read -r test; do
        parts=0
        for part in picture voices text rest; do
          if [[ $test =~ ${!part} ]]; then parts=$((parts + 1)); fi
        done
        if ((parts != 1)); then
          echo "$test is in $parts parts of packages/pc-service/engine-tests.sh"
          failed=1
        fi
      done
      exit "$failed"
    }
    ;;
  *)
    echo "no part ${1:-}" >&2
    exit 2
    ;;
esac
