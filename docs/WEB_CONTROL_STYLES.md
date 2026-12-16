# Web and desktop control styles

Web and desktop use the same optional, scoped CSS themes. These modifiers style
existing HTML controls; they do not implement SwiftUI style protocols or reproduce
platform-native appearance. Group modifiers inherit through the DOM, a nearer
style overrides its group, and explicit `.style(...)` declarations take precedence.

| Modifier | Implemented names | Browser behavior |
| --- | --- | --- |
| `controlSize` | `mini`, `small`, `regular`, `large`, `extraLarge` | Control font size, minimum height and padding. Explicit Switch geometry remains authored by Switch. |
| `buttonStyle` | `automatic`, `plain`, `borderless`, `bordered`, `borderedProminent`, `link` | Native button interaction with browser-default, unadorned, outlined, tinted filled or link-like presentation. |
| `toggleStyle` | `automatic`, `checkbox`, `switch` | Native checkbox interaction and accessibility; `switch` changes its visual track and thumb. It remains a checkbox semantically. |
| `pickerStyle` | `automatic`, `menu` | Native HTML select menu. Segmented, radio-group, wheel and inline picker styles are not implemented. Use RadioGroup for radio controls. |
| `textFieldStyle` | `automatic`, `plain`, `roundedBorder` | Native single-line input with default, unadorned or rounded border presentation. |
| `textEditorStyle` | `automatic`, `plain` | Native textarea with default or unadorned presentation; applies to TextEditor and TextArea. |
| `listStyle` | `automatic`, `plain`, `inset`, `grouped`, `insetGrouped`, `sidebar` | Row spacing, separators, rounded groups and background treatment. Does not add list selection, editing or virtualization. |
| `labelStyle` | `automatic`, `titleAndIcon`, `titleOnly`, `iconOnly` | Shows the requested label parts. Icon-only labels visually clip the title while retaining it for accessibility. |
| `progressViewStyle` | `automatic`, `linear`, `circular` | Native progress semantics with a browser bar or CSS ring. Indeterminate rings rotate unless reduced motion is requested. |

Unrecognized names remain inert metadata for compatibility with older applications
where these modifiers had no visual implementation. They are not supported custom
styles. These named variants are shared web themes, not a general ButtonStyle or
ToggleStyle protocol boundary. Browser editing, selection, focus and binding remain
owned by the existing renderer and native HTML controls.

The web renderer installs one `style[data-mun-control-styles]` stylesheet when a
control-style modifier, or a View retagged by `.accessibilityHeading` or
`.accessibilityContainer` (marked `data-mun-tag`), is mounted. The sheet also holds
the zero-specificity reset that keeps a retagged `<h1>`, `<ul>` or `<li>` looking
like the stack or Text it was ([accessibility](ACCESSIBILITY.md#headings)). A server-rendered document can include the same
CSS before hydration to avoid an unstyled first paint:

```ts
import { controlStylesCSS, renderToHTML } from '@mun-ui/web'

const html = `<style data-mun-control-styles>${controlStylesCSS}</style>${renderToHTML(view)}`
```

If the document uses a restrictive style CSP, include the stylesheet in the trusted
HTML shell with the appropriate nonce or hash. The renderer reuses that marked
stylesheet. The desktop template already permits the renderer's inline styles.

The shared desktop parity fixture contains four contracts covering inherited and
nested themes, authored overrides, styled native-control bindings, input identity,
focus and Unicode selection across style changes, label visibility and progress
semantics. This is not a claim that every theme has identical pixels in each engine
or that all SwiftUI style variants are implemented.

## Vector symbol rendering modes

`Image(VectorSymbol(...)).symbolRenderingMode(...)` paints existing SVG paths:

- `automatic`, `multicolor`, or `null` retain authored fill, stroke and opacity.
- `monochrome` paints filled and stroked layers with `currentColor` while keeping
  `fill: none` and `stroke: none` unchanged.
- `hierarchical` uses `currentColor`, with layer one at its authored opacity,
  layer two at 65% of authored opacity and subsequent layers at 35%. This is an
  explicit ordinal convention for Mün path layers, not SF Symbol role metadata.
- `palette` uses CSS variables `--mun-symbol-palette-primary`,
  `--mun-symbol-palette-secondary` and `--mun-symbol-palette-tertiary` on the first,
  second and subsequent layers respectively. Each defaults to `currentColor`.

Modes inherit through containing Views and can be overridden on an Image. Changing
or removing a mode retains path nodes and geometry. Raster images are unaffected.
`symbolVariant` remains unsupported: Mün has no bundled SF Symbol variants or
authored-variant protocol, and changing fill cannot manufacture the correct path.
For SSR, include the exported `symbolRenderingCSS` in
`<style data-mun-symbol-rendering>...</style>` alongside the control stylesheet.
