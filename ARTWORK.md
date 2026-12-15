# Artwork and credits

The Musika contributors created the waveform mark, theme and Mika rig. The original visual assets are distributed with the project under [GPLv3 only](LICENSE). Third-party fonts, interface icons and libraries keep their [own licenses](src-tauri/notices).

| Artwork | Source and use |
| --- | --- |
| Musika icon | [Waveform mark](public/mark.svg) and [desktop icons](src-tauri/icons) |
| Dusk | [Mountain wallpaper](public/dusk.png) displayed behind the translucent panels |
| Preview covers | [Nine illustrated sleeves](public/sleeves.png) arranged as a single 3 × 3 image |
| Mika | [Layered vector portrait](src/mascot/musika.svg) and [animation controller](src/mascot/motion.ts) |
| Documentation | [Screenshots and animation](docs/images) from the app with fictional library data |

Dusk and the fictional album covers were generated with OpenAI image tools for Musika. The wallpaper draws on Japanese woodblock landscapes and the colors of Catppuccin Mocha. A connected library displays artwork supplied by the user's server. When MusicBrainz is enabled, Musika also displays and locally caches thumbnails from the [Cover Art Archive](https://musicbrainz.org/doc/Cover_Art_Archive/API) for search results and wishlist entries. No music or external library is bundled.

Regenerate the platform icons from the project root with `npm run tauri -- icon public/mark.svg`.

## Mika

[The layered SVG](src/mascot/musika.svg) is a hand-authored, transparent chest-up anime portrait adapted from a user-provided character reference. Its 320 × 352 viewBox contains the neutral expression, lilac headphones, hands, crossed arms and facial details. The bundled SVG is the source artwork. All styles and gradients use local resources.

Each closed eyelid is a single filled curve with two tapered lash tips. [The rig](src/mascot/rig.ts) mirrors that curve across the face and adjusts each side independently during eye rubs. Keep the tips in the contour so they move with the lid through blinks, smiles and sleep. Each open lash shares its transform with the corresponding iris clip. Curiosity raises one brow and lid, while a pout narrows both eyes. The surprised mouth and open smile share a tapered opening.

[Hair motion](src/mascot/hair.ts) uses damped springs to move the fringe, side locks and nape tips around fixed roots. Each lock carries its own highlight. The springs reset after a long frame gap. The breath channel drives the collarbones, shoulders, straps and fabric together and slows during sleep.

The Musika contributors drew the hoodie, sweater and new hair and facial details directly in the portrait SVG. [Outfit styles](src/mascot/appearance.css) keep the original look as the default. Both long sleeves follow the upper arm and elbow, and the cuffs rotate with the wrists. Check the folded sleeves separately. Only the earcup shells, rails and band take on the chosen headphone color. The pads stay dark.

The mouth crease tapers at both corners. Its center anchors the lower lip’s peach tint, short shadow and reflected light. The lower lip widens with a smile and rounds into a pout. Keep both layers inside `closedMouth` so they fade together during a covered yawn.

The lilac headset is part of the same SVG. The padded arch and sliders (`phoneBand`) flex around the hinges at x = 58 and 262. The two earcups (`phoneR` and `phoneL`) keep their shape throughout the lift. The portrait shows the narrow edges of the shells, with the dark cushions resting against the hair. Both cups share one drawing (`m-cup`), mirrored across the head. Keep them parallel to the temples and let the head layer supply the tilt. Check the crown at the top of a nod.

Mika lifts the headset with both hands over 1.4 seconds. The `phones` value runs from 0 to 1. A pause before the cushions are seated reverses the lift. Once seated, the headphones stay on for the configured pause delay. Both wrists meet the earcups below the portrait. At chest height the near edge (`phoneRim`) keeps the tilted band visible. Mika glances down and blinks as she lifts the band over her hair. The pads settle by 68% of the movement. After 70% the two hands release in sequence. Check the grip at chest height and at the temples, including when playback changes direction mid-lift.

Mika’s hand poses use separate silhouettes, shadows and nail shapes drawn in perspective. In the cheek pose the index follows the temple and the little finger overlaps the shaded palm. The thumb is behind the fingers on the way up. It tucks behind the jaw as a contact shadow appears. The hand reaches the jaw before the head settles and withdraws after the head rises. The cheek and headphone grips attach to the animated forearm at local y = 2, with vertical tangents at ±12 units (`wristRadius`). The shadow meets this seam 0.6 and 4.5 units inside the thumb side. The folded hand and forearm share one continuous outline. When adjusting a pose, check the outline, shadows and contact points at the midpoint of the gesture as well as the final frame.

After a pause the native clock can switch to the collar route. On this route the phase runs from 1 at the ears to 0 at the collar and then to −1 when put away. The final leg starts 1.4 seconds before sleep. The arch passes behind the hair and the rigid cups turn inward. Each wrist follows its cup's hinge until the grip releases. Once parked, the headset moves in shoulder space and both hands are available for gestures.

- [Fingertip controls](src/mascot/fingers.ts) move the contour, nail and shading together around each fingertip. Keep hand paths in absolute M, L, Q and C coordinates with spaces between x and y. Each hand binds a separate copy on first use so the index through little finger can release in sequence.
- [rig.ts](src/mascot/rig.ts) binds the named SVG layers to pose values. The shoulders and forearms share elbow coordinates. Both wrist edges are calculated from each hand’s rotation. The right hand is on the viewer’s left. The left ear grip is mirrored in shoulder space, with its own wrist target. The folded left hand tucks behind the right upper arm. Preserve the `data-part` names when revising the drawing.
- [motion.ts](src/mascot/motion.ts) blends poses and handles secondary motion. [expressions.ts](src/mascot/expressions.ts) projects the shared session clock into a scene and adds personality gestures. Each portrait handles its own blinks and gaze.
- [personality.ts](src/mascot/personality.ts) recognizes strokes in the animated head’s coordinate system. The native state receives a gesture and direction. Cursor positions stay local.
- [Rhythm analysis](src-tauri/src/rhythm.rs) estimates beat phase, confidence, accents and sustained energy on the existing FFT worker. Bass and overall energy drive movement amplitude. The listening animation keeps a continuous phase across variations, adjusting its speed toward reliable beats and easing into a slower nod when timing is uncertain. The controller uses no genre tags or external services.
- [gaze.ts](src/mascot/gaze.ts) converts pointer positions into face coordinates and eases the pupils toward nearby targets. Its tests cover rotated faces, small portraits, blinks and the return to an idle gaze.
- [Companion.tsx](src/mascot/Companion.tsx) presents the same rig in the desktop window and separates dragging from click gestures.
- [Mascot.tsx](src/mascot/Mascot.tsx) reads the player, schedules animation frames and suspends work on hide.
- [motion.test.ts](src/mascot/motion.test.ts) exercises the controller and checks the rig against the actual SVG markup. The wake-up begins from the most recent pose, including an interrupted nod. It holds the headphones back until her hand clears her mouth.
- [rig.test.ts](src/mascot/rig.test.ts) checks arm transitions, wrist alignment, contact with the head, and both elbow pivots.

| State | Variations |
| --- | --- |
| Idle | Breath, double blink, curious tilt, glance |
| Listening | Nod, sway, eyes closed, bounce |
| Bored | Covered yawn, chin in hand, sleepy blink, cheek puff |
| Clicked | Puff, folded arms, turned-away pout, blush |
| Sleeping | Four combinations of head tilt and breathing tempo, with a crescent and drifting sleep marks |
| Waking | Right eye, left eye, both eyes together, or alternating eyes, followed by a covered yawn and a blink |

The three eye-rub and yawn hand drawings share a wrist with the existing forearm. The curled fingers follow a small ellipse at the closed lid. The open and cupped hands use different contact points on the mouth. Each pose mirrors to the other arm. The rig computes the wrist from the contact point in head space, so it follows head tilt, shoulder lift and head turns. The lips close as soon as the hand withdraws, including during an interruption.

The 4.4-second wake-up reserves the first two seconds for the eye rub. The hand covers the yawn before the headset starts moving at 3.42 seconds. Separate shuffled sets choose the rub and the hand pose for each kind of yawn. [rig.test.ts](src/mascot/rig.test.ts) checks the wrist seams, hand contacts, interruptions and visible SVG layers.

A single-ear adjustment reuses the existing grip. The active hand and its cup share a short vertical displacement along the rail. Check both sides at contact and during release. The other hand stays down. Each pair of adjustments spans 210 seconds with individual gaps between 60 and 150 seconds.

[Native behavior](src-tauri/src/mika/behavior.rs) tracks elapsed silence, reactions and headset deadlines across both portraits. Keep the 1,400 ms lift, 3,420 ms wake delay and 4,400 ms wake duration in sync with the frontend. The native clock and each WebView have different time origins. Use snapshot age when restoring a hidden window. [Mascot.tsx](src/mascot/Mascot.tsx) stops cursor sampling while Mika sleeps and draws at a reduced rate after she settles. Gesture timings and the delay options live in [motion.ts](src/mascot/motion.ts).
