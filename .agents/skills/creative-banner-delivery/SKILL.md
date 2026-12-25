---
name: creative-banner-delivery
description: Organize campaign banner resizes into Figma sections, export and name JPG, PNG, GIF or MP4 files against a placement spec, assemble previews, and upload or replace the resulting files in Asset Manager. Use for banner production requests such as «разложи по секциям», «выгрузи ресайзы», «гиф без бендинга» or «обнови креативы в Assets».
---

# Creative banner delivery

Run the stages implied by the request. An export can end with local files. Upload or replace files when the user requests delivery to Asset Manager. Treat previous campaigns as examples and verify the current requirements and sources.

## Requirements and mapping

- Read the specified Figma source and requirements tab. Use the video banner tab for MP4. Record each placement's channel, platform, creative, dimensions, allowed formats, size limit and applicable media, legal and CTA requirements. Follow linked placement specs when a needed detail is delegated to them. Keep rows distinct even when dimensions match.
- Normalize dimension separators to lowercase Latin `x` and use actual frame dimensions. Commas and slashes in the format column both denote alternatives: choose exactly one allowed format per placement (e.g. `JPG, PNG, GIF` means one resize, not three). Produce multiple formats only if the user explicitly requests them. Use the explicit current format choice or the established target section if allowed. An explicit PNG-only requirement stays PNG unless the user overrides it. In this Figma workflow, when a static source is absent and a matching animation sequence exists, use GIF even if the sheet lists a static format unless current instructions specify otherwise. Flag that exception in the delivery summary.
- Map each placement to its exact source creative and frame or ordered sequence. If assets are missing, search the linked source and relevant creative sections. Report unresolved placements and export the verified ones. Avoid upscaling, cropping, stretching or inventing a missing frame without authorization.

## Figma and naming

- Use the Figma connector and applicable Figma skills. Inspect the actual target and a neighboring template. Create nested sections `FORMAT / Subchannel / Platform / Creative`, using uppercase format and exact placement names. Stop section nesting at `Creative`: place the resize frames directly inside that section, with no size or resolution subsections. Name each frame simply `WIDTHxHEIGHT` using its actual dimensions, including every frame in a GIF row. Place GIF frames left to right in playback order and successive sizes below each other.
- Clone native frames so instances, layer order, styling and effects stay editable. Keep the master in place. For a targeted refresh, map and verify each new frame before replacing the old row. Preserve row position, export settings and adjacent resizes.
- Export at native dimensions. Default local paths mirror the section hierarchy: `FORMAT/Subchannel/Platform/Creative/WIDTHxHEIGHT.ext`. Use lowercase extensions. Follow an explicit destination hierarchy such as separate `banners/` and `video/` trees or the established target folders in Asset Manager. Resolve collisions through the correct path or report them before overwriting.

## Encode and verify

- Use native rendered source pixels. Export PNG losslessly and choose the highest practical JPG quality under the placement cap. Check exact bytes rather than rounded file sizes. If the spec is silent about decimal versus binary units, use the smaller cap.
- For GIF and MP4 production, read [media.md](references/media.md). Track source revisions so old exports are reused only when they still match the approved artwork and specs.
- Verify coverage against the placement list, actual format, decoded dimensions, bytes and animation or video properties. Check representative frames against the source, including legal readability and effect fidelity. Verify the archive contents, exact paths and integrity. When requested, include a local HTML preview with relative media links and filters by creative, platform and format. Keep the preview with its assets and verify the links.
- For Asset Manager handoff or replacement, read [asset-manager.md](references/asset-manager.md). In the summary, link the finished Figma section, archive, preview or uploaded folder as applicable. List missing placements, approved deviations and any unverified handoff.
