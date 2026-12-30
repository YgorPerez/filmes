#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
mkdir -p build/test
javac -d build/test src/main/java/Trial.java src/test/java/TrialTest.java
java -ea -cp build/test cloud.temestudo.pilot.TrialTest
