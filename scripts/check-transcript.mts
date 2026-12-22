import { formatTimestamp, parseTimestamp } from '../src/lib/time';
import {
  mergeCues,
  parseCaptionTracks,
  parseInitialPlayerResponseFromHtml,
  parseJson3,
  chooseCaptionTrack,
  toTrackList,
  withJson3Format,
  findActiveSegmentIndex,
} from '../src/lib/transcript';

const assertions: Array<[string, boolean]> = [];
const check = (name: string, value: boolean): void => {
  assertions.push([name, value]);
};

check('format 0', formatTimestamp(0) === '00:00');
check('format 208', formatTimestamp(208) === '03:28');
check('format 3727', formatTimestamp(3727) === '1:02:07');
check('parse label', parseTimestamp('03:28') === 208);
check('parse label hours', parseTimestamp('1:02:07') === 3727);

const json3 = {
  events: [
    { tStartMs: 0, dDurationMs: 1200, segs: [{ utf8: 'Halo' }] },
    { tStartMs: 1000, dDurationMs: 1200, segs: [{ utf8: 'semua,' }] },
    { tStartMs: 2200, dDurationMs: 1500, segs: [{ utf8: 'hari ini' }, { utf8: ' kita' }] },
    { tStartMs: 60000, dDurationMs: 4000, segs: [{ utf8: 'Topik baru.' }] },
  ],
};

const cues = parseJson3(json3);
check('json3 cue count', cues.length === 4);
check('json3 text join', cues[2]?.text === 'hari ini kita');
check('json3 start', cues[1]?.startSec === 1);

const merged = mergeCues(cues);
check('merged line count', merged.length === 2);
check('merged keeps start', merged[0]?.startSec === 0);
check('merged label', merged[0]?.label === '00:00');
check('merged joins text', merged[0]?.text === 'Halo semua, hari ini kita');
check('merged gap split', merged[1]?.startSec === 60);

const playerResponse = {
  videoDetails: { videoId: 'abc12345678' },
  captions: {
    playerCaptionsTracklistRenderer: {
      captionTracks: [
        {
          baseUrl: 'https://www.youtube.com/api/timedtext?lang=en&v=abc12345678',
          languageCode: 'en',
          kind: 'asr',
          name: { simpleText: 'English (auto-generated)' },
        },
        {
          baseUrl: 'https://www.youtube.com/api/timedtext?lang=id&v=abc12345678',
          languageCode: 'id',
          name: { runs: [{ text: 'Indonesian' }] },
        },
      ],
    },
  },
};

const tracks = parseCaptionTracks(playerResponse);
check('tracks length', tracks.length === 2);
check('manual preferred', chooseCaptionTrack(tracks, 'id')?.languageCode === 'id');
check('fallback prefers manual', chooseCaptionTrack(tracks, 'de')?.languageCode === 'id');
check('track list names', toTrackList(tracks)[0]?.name.includes('otomatis') === true);
check('json3 format appended', withJson3Format(tracks[0]?.baseUrl ?? '').includes('&fmt=json3'));
check(
  'json3 keeps signature intact',
  withJson3Format(
    'https://www.youtube.com/api/timedtext?v=1&sparams=ip,ipbits&signature=AB12.CD34',
  ).startsWith('https://www.youtube.com/api/timedtext?v=1&sparams=ip,ipbits&signature=AB12.CD34&fmt=json3'),
);
check(
  'json3 replaces existing fmt',
  withJson3Format('https://x/api/timedtext?fmt=srv3&v=1') ===
    'https://x/api/timedtext?fmt=json3&v=1',
);

const html = `<html><script>var ytInitialPlayerResponse = ${JSON.stringify(playerResponse)};</script></html>`;
const parsed = parseInitialPlayerResponseFromHtml(html);
check('html player response', parseCaptionTracks(parsed).length === 2);
check('html malformed safe', parseInitialPlayerResponseFromHtml('<html>nothing</html>') === null);

check('active index first', findActiveSegmentIndex(merged, 0) === 0);
check('active index gap', findActiveSegmentIndex(merged, 30) === 0);
check('active index second', findActiveSegmentIndex(merged, 61) === 1);
check('active index empty', findActiveSegmentIndex([], 5) === -1);

const failed = assertions.filter(([, ok]) => !ok);
for (const [name, ok] of assertions) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);

if (failed.length > 0) {
  console.error(`${failed.length} assertion(s) gagal`);
  process.exitCode = 1;
} else {
  console.log(`\n${assertions.length} assertion lulus`);
}
