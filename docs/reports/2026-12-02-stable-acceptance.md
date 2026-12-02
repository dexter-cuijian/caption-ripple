# CaptionRipple 0.1.0 acceptance · 2026-12-02

The tested installation archive was `CaptionRipple-extension-0.1.0.zip`, built from `1535fc4e50a21117ff5f5fcc8371c4e30093b3ac`. SHA-256 was `24bfed92f82eb911d67c6c83a055ed33d37c7b0159b1e8d0bfb4daad15b4fb12`. The ZIP extracted without errors and its files matched the build directory byte for byte. It carries the runtime and model notices. TypeScript and all 230 automated tests passed. npm reported zero dependency advisories after the optional companion's ws update. [ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)

## Muted Chrome acceptance

Chrome for Testing 151.0.7922.34 ran the extracted package for 1,801.491 seconds with the tab and extension speaker output muted. Session continuity held for one epoch, with 28,788,800 captured PCM samples. All 250 final Chinese translations reached history. The overlay acknowledged 249 before stop. The remaining final was emitted and saved during the stop flush. The replay used the extension's local Chrome translator. The process mean was 55.5% of one CPU core and median summed RSS was 2,300 MiB on this test machine.

| Metric | Rendered | P50 | P95 | Gate |
| --- | ---: | ---: | ---: | ---: |
| Interim source | 180 | 0.975 s | 1.147 s | ≤1.500 s |
| Interim Chinese | 82 | 1.099 s | 1.135 s | ≤1.500 s |
| Final Chinese | 249 | 2.126 s | 2.904 s | ≤3.000 s |

## Names and participant counts

- The two count passages preserved 116 total and 36 with the same result, and the qualified estimate of at least two healthy hospital workers, in all six repeats. Earlier attempts exposed alternate forced-cut positions, including one missing part of the lower-bound qualifier. The final candidate rereads a short audio buffer and requires agreement on the retained part before restoring the count or qualifier.
- A video-scoped glossary preserved Maciej Krezel, guide Anna Ogarzynska, the Korean spelling of 박종석 and Moll. The first pass produced the correct rank for both skiers. Exact names can be supplied through existing video-scoped entries. [International Paralympic Committee](https://www.paralympic.org/news/krezel-sweeps-europa-cup-slalom-giant-slalom)
- One early hypothesis produced `다바시함` for Baba Shyam. The additional video-scoped alias was applied in a separate check with the same installed package, fed the captured row, and recovered Baba Shyam through the extension's on-device history translation. Another pass with the original scoped glossary already recognized a registered alias correctly.
- The independent first-pass Korean transcript had 168 raw and 160 corrected character edits across 1,207 reference characters (13.92% and 13.26%). The earlier 12.92% run used the same set of 23 passages and a separate Chrome replay. The count and name cases above were evaluated individually. Fixtures are from FLEURS Korean validation. IDs for the skier names, participant counts, hospital workers and last name sample are recorded in the fixture manifest. [Google FLEURS](https://huggingface.co/datasets/google/fleurs)

YouTube and Bilibili live playback were deferred per the December 2 release scope.
