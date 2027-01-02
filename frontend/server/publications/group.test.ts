import { expect, test } from 'vite-plus/test'
import { releaseGroup } from './group'

const NAME = 'Black Clover S02E13 1080p WEB '

test.each([
  ['[Judas] Black Clover - S02E13.mkv', 'judas'],
  ['[Naruto-Kun.Hu] Black Clover S2 - 13 [1080p].mkv', 'narutokunhu'],
  ['(Buzz-Subs) Black Clover - S02E13.mkv', 'buzzsubs'],
  ['[9volt] Black Clover - S02E13.mkv', '9volt'],
  ['Black.Clover.S02E13.1080p.CR.WEB-DL.H.264-VARYG.mkv', 'varyg'],
  ['Black Clover S02E13 WEB-DL-VARYG (Black Clover, Multi-Subs)', 'varyg'],
  ['Black Clover (2017) S02E13 1080p WEB x264-VARYG', 'varyg'],
  [NAME + 'H.264-Tsundere-Raws (CR)', 'tsundereraws'],
  [NAME + 'x264-Erai-Raws', 'erairaws'],
  [NAME + 'x264-Alpha-Subs', 'alphasubs'],
  [NAME + 'x264-Beta-Subs', 'betasubs'],
  [NAME + 'x264 -NanDesuKa (CR).mkv (Japanese, English Dubs)', 'nandesuka'],
  ['Black Clover - S02E13 [1080p][English Subtitles]-NeoLX.mkv', 'neolx'],
  [NAME + 'DUAL-VARYG', 'varyg'],
  [NAME + 'AAC2.0-Dark_Knight', 'darkknight'],
])('The group of %s is %s', (title, group) => {
  expect(releaseGroup(title)).toBe(group)
})

test.each([
  ...'Dual-Audio Multi-Subs Eng-Sub x264-10bit BD-Remux HEVC-AAC WEB-DL WEB-Rip Blu-ray x264-Multi-Subs DUAL-Anon x264-NOGRP'
    .split(' ')
    .map((end) => NAME + end),
  // The dash of a word, which may be a title.
  'Black Clover S02E13 Tsundere-Raws',
  'Black Clover S02E13-Final',
  ...'[1080p] [HEVC] [Multi-Sub] (Dual Audio) [WEB-Rip AV1] [ABCD1234] [中配] []'
    .split(/ (?=[[(])/)
    .map((start) => start + ' Black Clover - S02E13.mkv'),
  'Black Clover S02E13.mkv',
  '',
  ')',
])('%s names no group', (title) => {
  expect(releaseGroup(title)).toBeNull()
})
