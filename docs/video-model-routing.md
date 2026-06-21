# Video Repo Option B model routing

This repo does not currently contain a dedicated Video Repo generation route, but this routing table is ready to wire into Video Repo and Video Repo Pro when those modules are added.

## Goal

Stop using Sora as the default video generator. Sora should become an opt-in premium fallback because it is too expensive for normal cut-scene generation.

## Required WaveSpeed secret

Keep the WaveSpeed key server-side, the same way the OpenAI key is handled:

```bash
supabase secrets set WAVESPEED_API_KEY=your-wavespeed-key
```

Do not expose this as a `VITE_` browser variable.

## Default routing

| Intent | Default model | Input mode | Default settings | Product use |
| --- | --- | --- | --- | --- |
| Draft | `wavespeed-ai/ltx-2.3-spicy/image-to-video` | Image to video | 480p, 5s | Video Repo and Video Repo Pro cheap previews |
| Cut scene | `vidu/q3-pro/start-end-to-video` | Start/end frame to video | 720p, 5s | Controlled cut-scene transitions |
| Final | `alibaba/wan-2.5/image-to-video` | Image to video | 720p, 5s | Video Repo Pro final renders |
| Premium | `sora` | Text to video | 1080p, 5s | Explicitly confirmed premium fallback only |

## Recommended cut-scene flow

1. Generate or collect a start keyframe.
2. Generate or collect an end keyframe.
3. Use the LTX route for cheap draft motion if the user only has one keyframe.
4. Use the Vidu Q3 Pro start/end route when the user needs a true cut-scene transition.
5. Render accepted scenes through WAN 2.5 for Video Repo Pro final output.
6. Offer Sora only behind a confirmation step with an estimated cost.

## Cost controls

- Default every draft to 5 seconds.
- Default Video Repo to 480p drafts.
- Default Video Repo Pro to 720p final renders.
- Do not upscale until the user approves the draft.
- Require confirmation before Sora.
- Store model choice, duration, and resolution with each scene so costs can be audited later.

## Implementation helper

Use `src/lib/video-model-routing.ts` for shared route IDs, default resolutions, and product-tier behavior.
