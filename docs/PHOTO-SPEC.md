# Alba Coffee — Studio Product Photography Specification (`PhotoSlot`)

`PhotoSlot` makes real studio photography a first-class drop-in replacement for any `DrinkArt` key across all four Alba Coffee surfaces (Cashier POS, Customer QR, Barista Display, and Manager Admin) without layout or code changes.

## 1. File Format & Resolution
- **Format**: Transparent `WebP` (preferred) or transparent 24-bit `PNG`.
- **Dimensions**: `1200 × 1500 px` (`4:5` portrait aspect ratio).
- **Color Profile**: sRGB IEC61966-2.1.
- **Background**: Fully transparent alpha channel (`alpha = 0`). Do **not** bake a solid background into the asset; `PhotoSlot` and `DrinkArt` automatically place every product on a category-tinted soft arch or rounded blob (`--surface-2` or `--brand-soft`) and render a soft elliptical contact shadow (`--art-shadow`) underneath.

## 2. Camera & Lighting Model
- **Camera Angle**: Front three-quarter (`15°–18°` elevation above the rim), 85mm equivalent focal length to eliminate perspective distortion.
- **Key Light**: Single soft diffused key light from the **top-left (`315°`)**, creating a gentle highlight along the left rim and a soft gradient falloff across the right side of the vessel.
- **Fill Light**: Warm bounce fill from the right at `-1.5 EV` so shadow side retains matte ceramic or glass detail.
- **Framing Margin**: Leave `12%` transparent padding on top (for steam clearance) and `10%` at the base (where `PhotoSlot` anchors the contact shadow).

## 3. Vessel & Food Consistency
- **Hot Coffee & Tea**: Matte ceramic cup in warm oat glaze (`#FDFBF7` to `#E8E0D3`), visible crema or microfoam texture at the rim.
- **Iced Coffee & Cold Drinks**: Clear fluted or smooth studio glass with translucent ice cubes, visible milk-to-espresso layering, and subtle condensation droplets.
- **Bakery & Kitchen**: Served on a low-profile matte stoneware plate (`#FAF6EE`) angled at the same `15°` front three-quarter perspective.

## 4. Drop-In Usage
Pass `photoUrl` to `<PhotoSlot artKey="latte" photoUrl="/photos/latte.webp" />`.
- While loading, `PhotoSlot` displays a soft blurred warm placeholder (`--surface-2`).
- Once loaded, `PhotoSlot` applies the shared studio backdrop shape and elliptical contact shadow automatically.
- If `photoUrl` is omitted or fails to load, `PhotoSlot` falls back seamlessly to the layered studio SVG `DrinkArt`.
