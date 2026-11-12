// Audited web implementation limitations, not the native-IR SwiftUI manifest.
// LIMITED can include a supported subset; read each reason. NOT RUN is separate.
export const limitations = {
  'modifier:minimumScaleFactor': 'Stores a CSS variable; no automatic font-fitting implementation.',
  'modifier:allowsTightening': 'Stores a CSS variable; no automatic tightening implementation.',
  'modifier:colorMultiply': 'Stores a CSS variable; no color multiplication implementation.',
  'modifier:luminanceToAlpha': 'Uses grayscale, which does not convert luminance into alpha.',
  'modifier:truncationMode':
    'Tail ellipsis approximation. Middle is not implemented; head uses RTL direction and is not reliable bidi truncation.',
  'modifier:drawingGroup':
    'CSS isolation/paint containment, not an offscreen rasterization contract.',
  'modifier:dynamicTypeSize': 'CSS variable hook; no OS Dynamic Type integration.',
  'modifier:controlSize': 'CSS metadata only; no built-in size theme consumes it.',
  'modifier:buttonStyle': 'CSS metadata only; no built-in style implementation.',
  'modifier:toggleStyle': 'CSS metadata only; no built-in style implementation.',
  'modifier:pickerStyle': 'CSS metadata only; no built-in style implementation.',
  'modifier:textFieldStyle': 'CSS metadata only; no built-in style implementation.',
  'modifier:textEditorStyle': 'CSS metadata only; no built-in style implementation.',
  'modifier:listStyle': 'CSS metadata only; no built-in style implementation.',
  'modifier:labelStyle': 'CSS metadata only; no built-in style implementation.',
  'modifier:progressViewStyle': 'CSS metadata only; no built-in style implementation.',
  'modifier:symbolRenderingMode':
    'CSS metadata only; symbol rendering variants are not implemented.',
  'modifier:symbolVariant': 'CSS metadata only; symbol variants are not implemented.',
  'modifier:accessibilitySortPriority':
    'Data attribute only; does not change screen-reader traversal order.',
  'modifier:accessibilityElement':
    'contain maps to role=group; combine/ignore semantics are not implemented.',
  'modifier:accessibilityAction':
    'Maps one action to click; not native assistive-technology custom actions.',
  'modifier:scrollBounceBehavior':
    'Overscroll CSS approximation; does not implement size-dependent native bounce.',
  'modifier:scrollDismissesKeyboard':
    'Blurs active element on scroll; no interactive keyboard dismissal.',
  'modifier:foregroundStyle':
    'Primary CSS color only; secondary/tertiary are metadata and gradient text is not implemented.',
  'modifier:layoutPriority':
    'Positive priority prevents flex shrink; no general numeric SwiftUI priority negotiation.',
  'modifier:rotation3DEffect': 'CSS perspective/rotate3d; anchorZ argument is not applied.',
  'View:NavigationStack': 'Renders a main container, no navigation path/back stack.',
  'View:NavigationLink': 'Renders an anchor; no native navigation stack destination semantics.',
  'View:Menu':
    'Browser details disclosure with arrow/Home/End/Escape keyboard handling; not a native OS menu.',
  'View:ZStack':
    "An upper stack's empty area (for example VStack { Spacer(); Text }) is a hit target on web and blocks controls in a layer below it; allowsHitTesting(false) on the upper layer is the workaround.",
  ...Object.fromEntries(
    ['Rectangle', 'Circle', 'Capsule', 'RoundedRectangle'].map((name) => [
      `View:${name}`,
      'A bare Shape in an HStack/VStack without a frame has no intrinsic size on web; give it a frame or use it as a layer.',
    ]),
  ),
}

// These named effects have no built-in implementation, even if their metadata
// can be consumed by application CSS. Do not count setting a variable as PASS.
export const unsupported = new Set(
  [
    'minimumScaleFactor',
    'allowsTightening',
    'colorMultiply',
    'luminanceToAlpha',
    'controlSize',
    'buttonStyle',
    'toggleStyle',
    'pickerStyle',
    'textFieldStyle',
    'textEditorStyle',
    'listStyle',
    'labelStyle',
    'progressViewStyle',
    'symbolRenderingMode',
    'symbolVariant',
    'accessibilitySortPriority',
  ].map((name) => `modifier:${name}`),
)
