# True-shape nesting plan

Status: proposal, nothing built yet. Written 2026-12-14 against Website `ui/dashboard-topnav` and Runner `44bb24d`.

## Goal

Nest parts by their real outlines instead of their bounding boxes. Parts can then tuck into each other's notches and rotate freely, so more fit on a sheet. The nest runs in the browser and updates live. The Runner stays the safety gate: it re-checks every layout against the real Fusion bodies before CAM.

## How it works today

1. **Website:** `POST /api/plates/{id}/jobs {type:"arrange"}` queues `plate:arrange` with the plate's assignments and stock.
2. **Runner arrange** (`workflows/importPlate.py`):
   - Imports the parts and calls `AutoArrange`, which packs bounding boxes with `pack_rectangles`.
   - Returns `arrangement {version:1, mode:"conservative-bounding-box", inputs, fingerprint, placements:[{index, transform[16]}], geometry, spacing:0.26}` along with a screenshot.
3. **Website CAM request:** `POST …/jobs {type:"cam", arrange_job_id}` copies that arrangement into the `plate:cam` payload after checking that the inputs still match.
4. **Runner CAM** (`workflows/camPlate.py`):
   - Re-imports the parts and applies each `transform`.
   - Runs `validate_layout`, which checks that bounding boxes sit inside the 0.5 in frame and are at least `spacing` apart. It then rejects any end mill where `diameter + 0.01 > spacing`.

**What blocks true shapes:** `validate_layout` compares bounding boxes. Two parts that interlock always have overlapping boxes, so every true-shape layout fails, even when the real parts are far apart.

**What's already in place:**
- The website's `parseDxf` is a port of the Runner's `dxf_profile.py`. They match on all 9 Valor DXFs.
- Both shift each outline so its bounding-box corner sits at (0, 0), so the website's outline and the Fusion body share one frame.
- Arrangements live in `Jobs.response` and `Jobs.payload`, which are JSON, so the new layout format needs no database migration.

**Already a gap today:** the Runner hardcodes `spacing: 0.26` and a 0.5 in frame. The edge distance and part spacing the nest prototype lets you edit never reach it. This plan fixes that too.

## Design

### Placement format

The website sends one placement per part instance, in inches:

```
{ index, x, y, angle }   // angle in degrees, counter-clockwise
```

This means: take the part in its own frame (outline corner at the origin), rotate it by `angle` about the origin, then translate it by (x, y) on the sheet. The sheet origin is its bottom-left corner.

Both sides compute the same rigid transform from these values, so neither depends on the other's bounding box of a rotated shape.

In Fusion, the Runner builds the 4×4 transform in cm as follows:
- Add the existing +40 cm X offset for the plate area.
- For STEP parts, apply the `orient()` result first, then shift the body's bounding-box minimum to the origin.

### New arrangement mode

The new `arrangement.mode` value is `"true-shape"`. It adds three fields alongside the existing ones:
- `frame`: edge distance in inches.
- `spacing`: part spacing in inches. This field exists today but is hardcoded.
- `proposed`: the `{index, x, y, angle}` list the website sent.

`placements[].transform` stays exactly as it is, so `plate:cam` applies layouts the same way as before. Existing `conservative-bounding-box` arrangements keep their current validation.

### Runner check for true-shape layouts

Add `validate_true_shape_layout(occurrences, length, width, spacing, frame)`, used when `mode == "true-shape"`:

1. **Frame:** each body's bounding box must sit inside the frame, using the same test as today. This test holds at any rotation.
2. **Clearance:**
   - For each pair whose bounding boxes, grown by `spacing`, overlap, measure the exact minimum distance with Fusion's `MeasureManager.measureMinimumDistance(bodyA, bodyB)`.
   - Reject the layout if that distance is less than `spacing − 1e-6`.
   - The bounding-box prefilter keeps the number of exact checks small.
3. **No part inside another part's hole:**
   - Reject the layout if any part lies inside another part's outer outline.
   - Use `outer_outline_edges` to get the outline, then a point-in-polygon test on stroked edges.
   - This matters because `PocketBoundary` bounds each pocket by the part's outer outline. A part nested in a cutout would be milled away by the pocket that clears that cutout. Allowing parts inside holes is a later phase and needs a pocket-boundary change.

The cutter rule (`diameter + 0.01 ≤ spacing`) stays as it is. With true shapes, `spacing` means the real gap between part edges, which is exactly what the contour cutter needs.

### Arrange job carries the website's layout

`POST /api/plates/{id}/jobs {type:"arrange", layout:{frame, spacing, placements:[{index,x,y,angle}]}}` stores `layout` in the `plate:arrange` payload. When the payload has a `layout`, the Runner arrange job:
- applies the placements instead of calling `pack_rectangles`;
- runs `validate_true_shape_layout`;
- returns the arrangement with `mode:"true-shape"` and a screenshot as usual.

If the check fails, it returns an error that names the parts that collide, like today's `excess_parts`.

The website accepts the result only if it comes back with `mode:"true-shape"`. An older Runner ignores `layout` and bin-packs instead, and the website shows that as "Runner needs updating".

### Browser nester

The nester runs in a Web Worker so the page stays responsive. It sits behind the same `planSheets` / `nestSheet` interface, so concepts A, B and C need little change.

1. **Grow each outline by `spacing / 2 + chordTol`** using a polygon offset (Clipper2, `clipper2-js`, Boost licence).
   - `chordTol` is the arc-flattening tolerance. A flattened arc sits up to `chordTol` inside the real curve, so the margin keeps the real shape clear.
   - Use 0.0005 in for nesting. The 0.004 in used for previews is too coarse.
2. **Shrink the usable sheet** by `frame − spacing / 2`.
3. **Place parts** one at a time, largest first:
   - For each allowed angle, compute the no-fit polygon against every placed part with a Minkowski sum (Clipper2 `MinkowskiDiff`), plus the inner-fit rectangle of the sheet.
   - Choose the lowest, then leftmost, valid point.
4. **Allowed angles:** 0/90/180/270 by default. Add finer steps (for example every 15°) as an option, since more angles make nesting slower.
5. **Optional search:** keep improving the order and angles in the background (a genetic algorithm or random restarts, as SVGnest does) and swap in a better layout when one is found. The UI shows "Optimizing… 63% → 66%" and the user can stop it.
6. **Final check:** re-run the same rules as the Runner on the final layout (exact polygon distance ≥ spacing, frame, no containment) so a bad layout never reaches the Runner.

SVGnest is MIT-licensed. Use it as a reference rather than a dependency: it is SVG-bound and unmaintained.

### STEP parts

The website has no STEP reader.

**Phase 1:** STEP parts nest as their `Parts.length × width` rectangle, a 0° or 90° rectangle in its own frame. The Runner's true-shape check still validates the real body inside that rectangle, so this is safe, only less tight.

**Later:** a Runner `part:profile` job extracts the base outline once per file hash and caches it. This needs an additive `ALTER TYPE job_kind ADD VALUE` migration.

## Phases

1. **Runner support. Ship this first: it is backward compatible.**
   - Apply `layout` in the arrange job and add `validate_true_shape_layout`.
   - Make `camPlate` pick its check by mode, and pass `frame` and `spacing` through.
   - Add offline tests in `tests/` for the placement-to-transform math and the containment check.
   - Every Runner that serves both sites has to update before the website starts sending layouts.
2. **Website support:**
   - Allow `"true-shape"` in the `Arrangement` zod schema, with optional `frame` and `proposed`.
   - Accept `layout` on `POST …/jobs` and check that it covers every assigned instance exactly once.
   - Show the arrange error that names colliding parts.
3. **Browser nester:** the Clipper2 and no-fit-polygon worker, swapped in behind `nestSheet`. Keep the rectangle packer as a fallback and for comparison.
4. **Save a nest:** turn the nest UI's sheets into plates and assignments and queue arrange with `layout`. This is the step where the prototype starts writing to the database.
5. **Later:**
   - A background optimiser.
   - Finer angles.
   - STEP outlines from `part:profile`.
   - Parts inside holes, which needs pocket boundaries that leave out nested parts.

## Risks and open questions

- **`measureMinimumDistance` speed with hundreds of parts.** The bounding-box prefilter should keep it fine. Measure it on a 200-part sheet before relying on it.
- **Fitted-spline drift.** The Runner draws flattened DXF arcs as fitted splines (`sketch_runs`), which can bulge slightly past the polygon the website nested. The website's `chordTol` margin and the Runner's exact check cover this. Watch for layouts the Runner rejects for gaps that miss `spacing` by a few thousandths.
- **Tabs and part hold-down.** Tight nests leave thin webs of stock between parts. Check with a real cut that small parts stay put once their neighbours are cut free.
- **Who maintains the Runner:** the change has to land in Runner `main` and roll out to the Fusion machines that serve both sites.
