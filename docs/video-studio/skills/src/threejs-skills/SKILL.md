---
name: threejs-skills
description: Three.js r186 knowledge pack, 13 guides (CloudAI-X, MIT) - scene setup, geometry, materials, lighting, textures, loaders, animation, shaders (GLSL and TSL), post-processing (bloom, depth of field, glow), performance, interaction, React Three Fiber, glTF asset pipeline. Use when writing three.js, WebGL, WebGPU or React Three Fiber code, a 3D scene or particles in the browser, a 3D shot inside Remotion (@remotion/three) or HyperFrames, a shader or a 3D title. Italiano - scene 3D, particelle, shader, titoli 3D, effetti 3D nel browser.
---

# Three.js skills (pacchetto unico)

Bundle of the 13 `threejs-*` skills by CloudAI-X (MIT, see `LICENSE`), packed as one skill
so it uploads to a Claude account in one go. The guides are unchanged except for the file name: each guide's upstream `SKILL.md` is renamed `GUIDE.md` (a Claude account accepts one SKILL.md per zip). When a guide or its README mentions `SKILL.md`, it means that guide's `GUIDE.md`.

## How to use it

1. Pick the guide(s) for the task from the table below and read only those
   (`guide/<name>/GUIDE.md`, plus any file that guide points to, relative to its own folder).
2. If `CLAUDE-VIDEO-STUDIO.md` is in the chat, its rules and its taste registry come first.
3. For film-quality 3D renders prefer Blender; three.js is for browser and motion-graphics work.

| Task | Guide |
|---|---|
| New scene, camera, renderer, resize, render loop, tone mapping | `guide/threejs-fundamentals/GUIDE.md` |
| Shapes, 3D text, instancing, point clouds, lines | `guide/threejs-geometry/GUIDE.md` |
| Materials (PBR, toon, points, lines, node materials) | `guide/threejs-materials/GUIDE.md` |
| Lights, shadows, HDR environments | `guide/threejs-lighting/GUIDE.md` |
| Textures, UVs, color spaces, render targets | `guide/threejs-textures/GUIDE.md` |
| Loading glTF, Draco, KTX2, HDR/EXR | `guide/threejs-loaders/GUIDE.md` |
| Keyframes, skeletons, morph targets, clip blending | `guide/threejs-animation/GUIDE.md` |
| Custom GLSL / TSL shaders | `guide/threejs-shaders/GUIDE.md` |
| Bloom, depth of field, AO, grading, screen effects | `guide/threejs-postprocessing/GUIDE.md` |
| Slow scene, draw calls, GPU particles | `guide/threejs-performance/GUIDE.md` |
| Raycasting, orbit controls, drag, selection | `guide/threejs-interaction/GUIDE.md` |
| React Three Fiber and drei | `guide/threejs-react-three-fiber/GUIDE.md` |
| Compressing / validating glTF (gltf-transform, gltfjsx) | `guide/threejs-asset-pipeline/GUIDE.md` |
