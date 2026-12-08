# Look recipes (trap / rap / drill / hyperpop)

Starting points, not laws: always `preview_frame`, then adjust. Values are real parameter keys from `get_effect`; anything not listed keeps its default. Chains run left to right. `(+)` = toggle you must switch on.

## 1. Night-city trap (premium cinema)
Mood: dark, expensive, cold blue streaks. For performance shots at night, car lights, lean.
`anamorphic_lab`: `tog-flareMaster` true (+), `s-flareAmt` 0.7, `s-flareColor` 0.85, `s-flareLength` 0.6, `s-temp` -0.35, `s-contrast` 0.35, `s-lift` 0.03, `s-grain` 0.3, `s-halation` 0.35, `s-vignette` 0.3, `tog-letterbox` true (+).
Use for: verses and cinematic wide shots. Single effect, cheap.

## 2. Lo-fi VHS cassette
Mood: nostalgic, worn tape, street-footage feel.
`analog`: `knob:scanlinesAmt` 0.65, `knob:tearAmt` 0.3, `knob:chromaAmt` 0.35, `knob:noiseAmt` 0.2, `knob:barrelAmt` 0.3, `knob:vignetteAmt` 0.5, `knob:trackingErr` 0.15, `knob:phosphorAmt` 0.3, `sl-modDepth` 0.3.
Then optional `anamorphic_lab`: `s-grain` 0.25, `s-temp` 0.2, `s-sat` 0.85.
Use for: flashbacks, intros, whole-video aesthetic.

## 3. Drill glitch hook
Mood: aggressive, unstable, cuts hit on the kick.
`analog`: `knob:tearAmt` 0.55, `knob:dropoutAmt` 0.25, `knob:chromaAmt` 0.5, `knob:rollBar` 0.2, `btn-sort` true (+), `sl-sortThresh` 0.55, `sl-sortPasses` 4, `seg:sortDir` "VERT", `sl-modDepth` 0.8, `sl-reactSens` 1.4.
Use for: hooks and drops. Keep it for 4-8 bars; tone down for verses. Needs the clip's audio.

## 4. Cyber tracker overlay
Mood: surveillance / data HUD on dancers and crowd.
`blob_tracker`: `seg:detect` "MOTION", `sThr` 120, `sMin` 150, `sConnGlow` 60, `sConnOp` 90, `sLW` 4, `sBgOp` 70, `flow-on-btn` true (+), `flow-trail-sl` 3, `ar-on-btn` true (+), `ar-bass-gain` 140, `ar-onset-sens` 120.
Then `anamorphic_lab`: `s-temp` -0.25, `s-contrast` 0.3, `s-grain` 0.2.
Use for: rage and drill with movement. Heaviest effect: preview a lot, render a short cut first.

## 5. Cinema lens on a busy background
Mood: the artist pops, the street melts into bokeh.
`bokeh`: `seg:bokehStyle` "ANAMORPHIC", `sl-bokehRadius` 18, `sl-anamRatio` 2.39, `sl-anamSqueeze` 1.4, `sl-anamVignette` 0.3, `knob:bokehBloom` 0.8, `knob:bokehFeather` 0.5.
Then `anamorphic_lab`: `s-grain` 0.3, `s-halation` 0.3, `s-temp` -0.15.
Use for: performance shots with a visible person. Needs a person in frame; check the mask in the preview.

## 6. Silhouette pop on the drop
Mood: the artist jumps out of the picture with organic blobs on every kick.
`blob_reveal`: `btn-seg` true, `sl-thr` 45, `sl-feather` 4, `sl-opacity` 100, `sl-audioexp` 36, `sl-bsens` 1.3, `sl-bgap` 0.3, `sl-maxblobs` 18.
Then `analog`: `knob:chromaAmt` 0.3, `knob:noiseAmt` 0.12, `sl-modDepth` 0.5.
Use for: intros and drops. Raise `sl-audioexp` for bigger blobs.

## 7. Ghost / phantom
Mood: supernatural, the artist is a refractive shimmer of the background.
`invisible`: `bfx` true (+), `sl-gho` 100, `sl-dist` 75, `sl-ew` 5, `sl-grow` 10, `sl-echo` 60, `sl-hair` 30.
Then `anamorphic_lab`: `s-temp` -0.4, `s-grain` 0.35, `s-vignette` 0.4.
Use for: dark hooks, horror-trap. Needs a static background behind the person.

## 8. Codeine-wave time smear
Mood: slow, drowsy, trails of motion.
`time_machine`: `mapMode` "RADIAL", `knob:tMix` 0.85, `knob:tBlur` 0.3, `knob:tContrast` 1.4, `knob:tCacheSize` 90, `btn-interp` true.
Then `analog`: `knob:feedbackAmt` 0.4, `knob:feedbackDecay` 0.5, `knob:hueShift` 0.15, `knob:bloomAmt` 0.5, `sl-modDepth` 0.35.
Use for: slow sections, outros, dancers (try `mapMode` "MOTION").

## 9. Hyperpop pixel mosaic
Mood: bright, digital, chaotic, beat-cut.
`quadtree`: `knob:qMaxDepth` 8, `knob:qThreshold` 0.004, `knob:qMix` 0.9, `knob:qBorderOpacity` 0.6, `borderMode` "TINT", `knob:qBorderHue` 0.8, `btn-square` true, `sl-modDepth` 0.7, `sl-reactSens` 1.3.
Then optional `analog`: `knob:chromaAmt` 0.6, `knob:noiseAmt` 0.15.
Use for: hyperpop and glitch edits. `knob:qMix` 0.4 gives a subtle version.

## 10. Hologram point cloud
Mood: futuristic intro, visualiser feel.
`pointcloud`: `sDepth` 3, `sSize` 1.2, `sBri` 1.6, `sNoise` 0.4, `sBloom` 1.8.
Use for: intro/outro title shots, album visualisers. Photos work great (use `render_video` with `seconds` + `audio_input`).

## 11. Oil-paint interlude
Mood: art-house flashback, album-cover still.
`painting`: `paint` true (+), `style` "OIL", `sKernel` 7, `sSectors` 8, `sImpasto` 0.7, `sLight` 0.8, `knob:sColor` 0.7, `knob:sBloom` 0.4.
Variants for `painting`: `style` "POINTILLISM" (`sDots` 320, `sDotSize` 3), "EXPRESSIONISM" (`sSwirl` 1.4, `sEnergy` 2.5).
Use for: storytelling cut-aways; `render_image` for artwork.

## 12. Warm sunset rap grade
Mood: golden hour, film warmth, soft glow.
`anamorphic_lab`: `s-temp` 0.4, `s-exposure` 0.1, `s-contrast` 0.25, `s-sat` 1.1, `s-rolloff` 0.5, `s-grain` 0.35, `s-halation` 0.5, `s-bokeh` 0.3, `tog-flareMaster` true (+), `s-flareAmt` 0.45, `s-flareColor` 0.1, `s-ratio` 2.39.
Use for: daytime, car, street scenes.

## 13. Hard-contrast black-and-white-ish drill grade
Mood: gritty, desaturated, high contrast.
`anamorphic_lab`: `s-sat` 0.25, `s-contrast` 0.6, `s-lift` 0, `s-exposure` -0.2, `s-grain` 0.55, `s-vignette` 0.5.
Then `analog`: `knob:scanlinesAmt` 0.35, `knob:noiseAmt` 0.15, `knob:tearAmt` 0.2, `sl-modDepth` 0.4.
Use for: drill, UK-style street clips.

## 14. Glitch background, clean artist
Mood: the person stays natural, the world around glitches.
`bokeh`: `seg:bokehStyle` "NORMAL", `sl-bokehRadius` 6, `seg:bgfx` "DATAMOSH", `knob:dmGlitch` 0.5, `knob:dmDrift` 2.5.
Then `anamorphic_lab`: `s-grain` 0.2, `s-contrast` 0.25.
Variants for `bokeh`: `seg:bgfx` "PIXEL SORT", "LIQUID" or "LAVA" instead of "DATAMOSH". Needs a person in frame.

## 15. Rage-neon thermal
Mood: heat-vision / security cam, loud and weird.
`blob_tracker`: `fx-thermal` true (+), `fx-blob` true, `seg:detect` "LUMA", `sConnGlow` 40, `sLW` 3.
Then `analog`: `knob:scanlinesAmt` 0.5, `knob:chromaAmt` 0.4, `knob:noiseAmt` 0.2.
Use for: rage, short hits. Check the preview: `fx-thermal` changes colour a lot.

Tuning tips: grain and halation above ~0.6 look dirty on mobile screens; `sl-modDepth` above 0.8 on `analog` makes the picture unreadable on loud tracks (fine for 4 bars, not for 3 minutes); always compare a quiet and a loud frame.
