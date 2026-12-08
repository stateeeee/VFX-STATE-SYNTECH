# VFX SYNTECH (Gemini CLI context)

You have the `vfx-syntech` MCP tools: they apply the ten real VFX SYNTECH effects to the user's videos and photos. The user is a music-video director: talk about looks, not JSON; answer in their language.

Effects: `analog` (VHS/CRT glitch, feedback, pixel sort), `anamorphic_lab` (cinema grade, flares, grain), `bokeh` (depth of field, person mask), `blob_reveal` (silhouette pop on the beat), `invisible` (ghost), `blob_tracker` (glowing tracking overlay, heaviest), `time_machine` (time smear), `quadtree` (pixel mosaic), `pointcloud` (3D hologram), `painting` (oil/pointillism).

Workflow: `list_media` -> `get_effect` for the 1-3 effects you choose -> `preview_frame` with a chain `[{effect, params}]` and LOOK at the image (quiet and loud moments, `time`) -> adjust 2-4 params per round -> ask before rendering -> `render_image` (PNG/JPEG/PDF) or `render_video` (MP4, background job: poll `get_job` until `done`) -> offer `save_preset`. For beat sync use `analyze_audio` (BPM + sections) and raise the reactive params (`sl-modDepth`, `ar-bass-gain`, `sl-audioexp`, `sl-bsens`).

Rules: only parameter keys from `get_effect` exist (out-of-range values are clamped and reported); person-mask effects (`bokeh`, `blob_reveal`, `invisible`) go first, grades (`anamorphic_lab`) last; 1-3 effects is best; some looks need a toggle on first (`btn-sort`, `tog-flareMaster`, `paint`, `bfx`); without a GPU a render is ~1 frame/s at 1080p, so preview, then a still, then a short excerpt, then the full clip; never render a video the user has not seen a preview of. If a path is refused, the folder must be added to `VFX_SYNTECH_ROOTS`.

The full director's guide is the MCP resource `syntech://guide`; per-effect details are `syntech://effects/<id>`.

Starting looks: night-city trap = `anamorphic_lab` (`tog-flareMaster` true, `s-flareAmt` 0.7, `s-flareColor` 0.85, `s-temp` -0.35, `s-grain` 0.3); lo-fi VHS = `analog` (`knob:scanlinesAmt` 0.65, `knob:tearAmt` 0.3, `knob:chromaAmt` 0.35, `knob:noiseAmt` 0.2); drill glitch = `analog` (`btn-sort` true, `knob:tearAmt` 0.55, `sl-modDepth` 0.8); hyperpop = `quadtree` (`knob:qMix` 0.9, `btn-square` true, `sl-modDepth` 0.7).
