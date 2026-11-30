Intel Open Image Denoise — RT HDR, color-only, pesi del modello `rt_hdr.tza`.

Origine: https://github.com/RenderKit/oidn-weights (copia del repository
gkjohnson/three-gpu-pathtracer, esempio v0.0.28).
Licenza dei pesi/Open Image Denoise: Apache-2.0.
Runtime `oidn-webgpu`: MIT (https://github.com/pissang/oidn-webgpu).

Il file viene scaricato dal browser solo alla prima denoise della vista F4;
in assenza di WebGPU il programma usa il filtro bilaterale integrato.
