# Mün WKWebView parity

Generated evidence from `pnpm test:desktop:parity`. See [scope, fixes and reproduction](WEB_DESKTOP_PARITY.md).

Same production assets in Chromium and actual Tauri WKWebView. PASS is only the stated contract, not all arguments, visual pixels or SwiftUI parity.

Generated: 2026-11-12T01:54:26.424Z

Chromium: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/156.0.8078.4 Safari/537.36

WKWebView: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)

## Contracts

| Contract | Chromium | WKWebView | Parity | Evidence / error |
|---|---|---|---|---|
| css.margin | PASS | PASS | PASS | Computed margin-left; representative argument only, no paint assertion |
| css.gap | PASS | PASS | PASS | Computed gap; representative argument only, no paint assertion |
| css.fontSize | PASS | PASS | PASS | Computed font-size; representative argument only, no paint assertion |
| css.bold | PASS | PASS | PASS | Computed font-weight; representative argument only, no paint assertion |
| css.fontWeight | PASS | PASS | PASS | Computed font-weight; representative argument only, no paint assertion |
| css.italic | PASS | PASS | PASS | Computed font-style; representative argument only, no paint assertion |
| css.underline | PASS | PASS | PASS | Computed text-decoration-line; representative argument only, no paint assertion |
| css.strikethrough | PASS | PASS | PASS | Computed text-decoration-line; representative argument only, no paint assertion |
| css.monospacedDigit | PASS | PASS | PASS | Computed font-variant-numeric; representative argument only, no paint assertion |
| css.kerning | PASS | PASS | PASS | Computed letter-spacing; representative argument only, no paint assertion |
| css.tracking | PASS | PASS | PASS | Computed letter-spacing; representative argument only, no paint assertion |
| css.baselineOffset | PASS | PASS | PASS | Computed top; representative argument only, no paint assertion |
| css.lineSpacing | PASS | PASS | PASS | Computed line-height; representative argument only, no paint assertion |
| css.multilineTextAlignment | PASS | PASS | PASS | Computed text-align; representative argument only, no paint assertion |
| css.textCase | PASS | PASS | PASS | Computed text-transform; representative argument only, no paint assertion |
| css.foreground | PASS | PASS | PASS | Computed color; representative argument only, no paint assertion |
| css.foregroundStyle | PASS | PASS | PASS | Computed color; representative argument only, no paint assertion |
| css.background | PASS | PASS | PASS | Computed background-color; representative argument only, no paint assertion |
| css.opacity | PASS | PASS | PASS | Computed opacity; representative argument only, no paint assertion |
| css.aspectRatio | PASS | PASS | PASS | Computed aspect-ratio; representative argument only, no paint assertion |
| css.scaledToFit | PASS | PASS | PASS | Computed object-fit; representative argument only, no paint assertion |
| css.scaledToFill | PASS | PASS | PASS | Computed object-fit; representative argument only, no paint assertion |
| css.layoutPriority | PASS | PASS | PASS | Computed flex-shrink; representative argument only, no paint assertion |
| css.zIndex | PASS | PASS | PASS | Computed z-index; representative argument only, no paint assertion |
| css.gridCellColumns | PASS | PASS | PASS | Computed grid-column-start; representative argument only, no paint assertion |
| css.gridCellAnchor | PASS | PASS | PASS | Computed place-self; representative argument only, no paint assertion |
| css.gridColumnAlignment | PASS | PASS | PASS | Computed justify-self; representative argument only, no paint assertion |
| css.scaleEffect | PASS | PASS | PASS | Computed scale; representative argument only, no paint assertion |
| css.rotationEffect | PASS | PASS | PASS | Computed rotate; representative argument only, no paint assertion |
| css.offset | PASS | PASS | PASS | Computed translate; representative argument only, no paint assertion |
| css.transformEffect | PASS | PASS | PASS | Computed transform; representative argument only, no paint assertion |
| css.projectionEffect | PASS | PASS | PASS | Computed transform; representative argument only, no paint assertion |
| css.clipped | PASS | PASS | PASS | Computed overflow; representative argument only, no paint assertion |
| css.cornerRadius | PASS | PASS | PASS | Computed border-top-left-radius; representative argument only, no paint assertion |
| css.border | PASS | PASS | PASS | Computed border-top-width; representative argument only, no paint assertion |
| css.shadow | PASS | PASS | PASS | Computed box-shadow; representative argument only, no paint assertion |
| css.blur | PASS | PASS | PASS | Computed filter; representative argument only, no paint assertion |
| css.brightness | PASS | PASS | PASS | Computed filter; representative argument only, no paint assertion |
| css.contrast | PASS | PASS | PASS | Computed filter; representative argument only, no paint assertion |
| css.saturation | PASS | PASS | PASS | Computed filter; representative argument only, no paint assertion |
| css.grayscale | PASS | PASS | PASS | Computed filter; representative argument only, no paint assertion |
| css.hueRotation | PASS | PASS | PASS | Computed filter; representative argument only, no paint assertion |
| css.colorInvert | PASS | PASS | PASS | Computed filter; representative argument only, no paint assertion |
| css.blendMode | PASS | PASS | PASS | Computed mix-blend-mode; representative argument only, no paint assertion |
| css.compositingGroup | PASS | PASS | PASS | Computed isolation; representative argument only, no paint assertion |
| css.tint | PASS | PASS | PASS | Computed accent-color; representative argument only, no paint assertion |
| css.backgroundStyle | PASS | PASS | PASS | Computed background-color; representative argument only, no paint assertion |
| css.hidden | PASS | PASS | PASS | Computed visibility; representative argument only, no paint assertion |
| css.allowsHitTesting | PASS | PASS | PASS | Computed pointer-events; representative argument only, no paint assertion |
| css.preferredColorScheme | PASS | PASS | PASS | Computed color-scheme; representative argument only, no paint assertion |
| css.scrollDisabled | PASS | PASS | PASS | Computed overflow; representative argument only, no paint assertion |
| css.scrollIndicators | PASS | PASS | PASS | Computed scrollbar-width; representative argument only, no paint assertion |
| css.scrollClipDisabled | PASS | PASS | PASS | Computed overflow; representative argument only, no paint assertion |
| css.listRowInsets | PASS | PASS | PASS | Computed padding-left; representative argument only, no paint assertion |
| css.listRowBackground | PASS | PASS | PASS | Computed background-color; representative argument only, no paint assertion |
| css.listRowSeparator | PASS | PASS | PASS | Computed border-block-start-style; representative argument only, no paint assertion |
| css.listSectionSeparator | PASS | PASS | PASS | Computed border-block-start-style; representative argument only, no paint assertion |
| css.style | PASS | PASS | PASS | Computed letter-spacing; representative argument only, no paint assertion |
| attribute.accessibilityLabel | PASS | PASS | PASS | DOM aria-label; screen reader behavior not tested |
| attribute.accessibilityHint | PASS | PASS | PASS | DOM aria-description; screen reader behavior not tested |
| attribute.accessibilityValue | PASS | PASS | PASS | DOM aria-valuetext; screen reader behavior not tested |
| attribute.accessibilityHidden | PASS | PASS | PASS | DOM aria-hidden; screen reader behavior not tested |
| attribute.accessibilityIdentifier | PASS | PASS | PASS | DOM data-accessibility-id; screen reader behavior not tested |
| attribute.accessibilityHeading | PASS | PASS | PASS | DOM aria-level; screen reader behavior not tested |
| attribute.accessibilityElement | PASS | PASS | PASS | DOM role; screen reader behavior not tested |
| attribute.className | PASS | PASS | PASS | DOM class; screen reader behavior not tested |
| attribute.withProps | PASS | PASS | PASS | DOM data-test; screen reader behavior not tested |
| layout.stacks | PASS | PASS | PASS | Measured stack axes, spacing, fill, padding and overlay placement |
| layout.grid | PASS | PASS | PASS | Measured track widths, spanning and gap |
| layout.transforms | PASS | PASS | PASS | Measured transformed bounds and center-position contract |
| text.wrapping-clamp | PASS | PASS | PASS | Measured line wrapping and two-line clamp without flex collapse |
| mun.state-binding-identity | PASS | PASS | PASS | Compiled .mun State/Binding, event, keyed reorder and focus/Unicode selection retention |
| mun.long-document-composition | PASS | PASS | PASS | 210k+ UTF-16 text and SYNTHETIC composition; not OS IME/undo/clipboard evidence |
| input.TextField | PASS | PASS | PASS | Input event writes Binding, external State updates same DOM node |
| input.TextArea | PASS | PASS | PASS | Input event writes Binding, external State updates same DOM node |
| input.TextEditor | PASS | PASS | PASS | Input event writes Binding, external State updates same DOM node |
| input.contenteditable | PASS | PASS | PASS | Plaintext editing retains DOM selection during an input-driven render |
| input.Toggle | PASS | PASS | PASS | Control click toggles Binding and external state updates checked/aria-checked |
| input.Switch | PASS | PASS | PASS | Control click toggles Binding and external state updates checked/aria-checked |
| input.Picker | PASS | PASS | PASS | Numeric option preserves type and disabled option semantics |
| input.RadioGroup | PASS | PASS | PASS | Numeric option preserves type and disabled option semantics |
| input.stepper-progress | PASS | PASS | PASS | Stepper step and progress value/max |
| presentation.menu | PASS | PASS | PASS | Visible named disclosure trigger opens/closes menu content |
| presentation.Sheet | PASS | PASS | PASS | Real top-layer presentation and close-to-Binding synchronization |
| presentation.Alert | PASS | PASS | PASS | Real top-layer presentation and close-to-Binding synchronization |
| presentation.Popover | PASS | PASS | PASS | Real top-layer presentation and close-to-Binding synchronization |
| events.focus-hover-tap-submit | PASS | PASS | PASS | DOM event dispatch and actual focus/blur; not OS pointer injection |
| disabled.native-button | PASS | PASS | PASS | Disabled button suppresses programmatic click and is inert |
| lifecycle.mount-dispose | PASS | PASS | PASS | Single appearance/disappearance and real DOM reference |
| graphics.canvas-svg | PASS | PASS | PASS | Canvas pixel readback and SVG namespace/path geometry |
| layout.geometry-resize | PASS | PASS | PASS | ResizeObserver updates proxy from 300 to 200 CSS px |
| layout.lazy-scroll | PASS | PASS | PASS | 1,000-row virtualization, actual scroll window and bounded materialization |
| compiler.layers-and-defaults | PASS | PASS | PASS | Typed static modifier calls preserve callback evaluation, Color conversion and default shadow color |
| layout.layer-alignment | PASS | PASS | PASS | Overlay bottomTrailing shares the content rectangle without enlarging it |
| graphics.shapes-clipping | PASS | PASS | PASS | Shape dimensions and browser-accepted clipping/masking; not pixel/squircle equivalence |
| graphics.filter-chain | PASS | PASS | PASS | Multiple filter modifiers compose in order |
| views.list-group-section | PASS | PASS | PASS | Grouping preserves sibling content and section heading order; List and Section rows are measured one per line at a shared leading edge |
| views.link-navigation | PASS | PASS | PASS | Local anchor destinations only; no native navigation-stack claim |
| input.slider | PASS | PASS | PASS | Range min/max/step and two-way numeric binding |
| input.file-picker | PASS | PASS | PASS | Accept/multiple and synthetic FileList delivery; native picker UI not exercised |
| input.focus-scope | PASS | PASS | PASS | Synthetic Tab wraps within scope; native focus restored on disposal |
| lifecycle.change-task | PASS | PASS | PASS | onChange old/new values, task restart and abort on disposal |
| lifecycle.stable-composed-refs | PASS | PASS | PASS | Callback/object refs coexist with lifecycle through reactive updates and cleanup |
| events.long-press | PASS | PASS | PASS | Synthetic pointer hold fires once; movement cancels a pending hold |
| events.drag-drop | PASS | PASS | PASS | Synthetic DataTransfer payload round trip and drop target state |
| identity.id | PASS | PASS | PASS | Sibling reorder preserves each keyed DOM node |
| identity.keyed | PASS | PASS | PASS | Sibling reorder preserves each keyed DOM node |
| motion.transaction-animation | PASS | PASS | PASS | Transaction and value-scoped opacity animate through an intermediate value to final state |
| text-fitting | PASS | PASS | PASS | Measured single-line text fits, restores after resize, and preserves reactive source/identity. |
| text-truncation | PASS | PASS | PASS | Head/middle keep whole graphemes and full accessible source; tail keeps DOM source, resize restores text, authored labels survive. |
| dynamic-text-presets | PASS | PASS | PASS | Explicit web font-size presets use root-relative sizes, preserving browser font preferences. |
| styles.buttons | PASS | PASS | PASS | Inherited browser button themes, nested overrides, action and explicit authored CSS |
| styles.inputs | PASS | PASS | PASS | Native input identity, binding, focus and selection survive style changes; switch is a styled native checkbox |
| styles.content | PASS | PASS | PASS | Styled list rows, visually hidden accessible label title and native progress semantics |
| styles.symbols | PASS | PASS | PASS | Existing SVG paths preserve geometry, identity and none paint across monochrome, ordinal hierarchy, palette and authored modes |
| effects.inline-transforms | PASS | PASS | PASS | Bare Text is transformable; measured translation, scaling, rotation, and 3D anchor depth preserve layout containers. |
| motion.transform-animation | PASS | PASS | PASS | Value-scoped and transaction animations interpolate scale, rotation and offset to the exact final value on bare Text and framed views; a document that is not rendering frames receives the final value immediately. |
| effects.filters-gradient | PASS | PASS | PASS | Mounted filters use SVG color channels and luminance alpha; the browser rasterizes the same definitions; gradient text clips to glyphs; disposal releases definitions. |
| layout.priority-scroll | PASS | PASS | PASS | Numeric priorities weight flex shrink; size-dependent overscroll observes content; scrolling does not blur editors in another pane. |
| layout.overlay-hit-testing | PASS | PASS | PASS | A full-size overlay never blocks the base, interactive overlay content still receives input, and a raw block element keeps its width under a layer. |
| controls.menu-keyboard | PASS | PASS | PASS | Menu arrow/Home/End focus, disabled items, Escape, selection and outside dismissal |
| controls.radio-keyboard | PASS | PASS | PASS | Independent native radio names, a single tab stop, arrow selection and disabled skipping |
| controls.stepper-range | PASS | PASS | PASS | Increment/decrement clamp at bounds, disable unavailable actions and format the value |
| controls.navigation-path | PASS | PASS | PASS | Registered local routes push/pop a Binding path and retain root editor DOM, value, selection and return focus |
| accessible-grouping | PASS | PASS | PASS | Noninteractive child Views combine or ignore with a name; controls remain accessible/focusable; updates and removal restore owned attributes. |
| accessible-default-action | PASS | PASS | PASS | Default/activate DOM actions support Enter and Space, retain native button activation, and clean up role/tabindex. |
| mun.gesture-closures | PASS | PASS | PASS | Compiled SwiftUI trailing-closure gestures fire: long press with default and labeled duration, tap, hover and Return submit; gestures sharing one element and DOM event all keep working and a recognized long press reports no tap. |
| mun.layer-closures | PASS | PASS | PASS | Builder-closure overlay (with alignment) and background render their content: the badge is placed top-trailing inside the base and a ShapeStyle background paints it. |
| mun.shapes-and-color | PASS | PASS | PASS | Shapes paint and fill their frame: fill, stroke and foregroundStyle are measured on the painted element; RoundedRectangle(namedArguments({ cornerRadius:  })) keeps its radius; Color is a View that fills a frame and a ZStack behind its content. |
| mun.conditional-identity | PASS | PASS | PASS | Compiled if/else branches are distinct identities: switching runs onDisappear/onAppear, replaces the element and resets the other branch's @State; withAnimation { } with no argument list applies its mutation. |
| mun.transition-shorthand | PASS | PASS | PASS | Compiled .transition(.opacity) and .transition(.move(edge:).combined(with:)) interpolate on insertion and on removal (the leaving element keeps animating outside the layout) instead of appearing and vanishing instantly. |
| state.environment-propagation | PASS | PASS | PASS | Changing an ancestor .environment value re-renders child and grandchild Views whose own props did not change, patching the existing elements. |
| hydration.browser-features | PASS | PASS | PASS | A hydrated server tree keeps what a client mount has: transformed bare Text stays a transformable box with scaled bounds and a Menu opens from the keyboard; frame(maxWidth: Infinity) fills its container. |
| hit-testing.zstack-layers | PASS | PASS | PASS | A same-size upper ZStack layer with allowsHitTesting(false) lets a real hit test reach the Button below; a hit-testable upper layer still receives it. |
| presentation.sheet-focus-return | PASS | PASS | PASS | Dismissing a Sheet through its binding while the modal is still open returns focus to the opener instead of dropping it on body. |
| mun.swiftui-spellings | PASS | PASS | PASS | A body that is a bare `if` and nested quotes in interpolation compile. SwiftUI spellings that used to compile and then throw when the View was created now work: Toggle(namedArguments({ isOn:  })) { }, Button(namedArguments({ action:  })) { }, Link(namedArguments({ destination:  })), List(data, namedArguments({ id:  })), implicit-member gradient colors, range arguments, .rotationEffect(.degrees), .padding([edges], n), .sheet and .alert. |
| lazy.resize-observer-quiet | PASS | PASS | PASS | Scrolling a LazyVStack whose rows are measured does not raise a ResizeObserver loop error: row measurement runs on the next frame, not inside the observer callback. |
| runtime.errors | PASS | PASS | PASS | No uncaught errors, rejections or CSP violations |

## Complete runtime API inventory

| API | Status | Contracts | Limitation |
|---|---|---|---|
| modifier:accessibilityAction | LIMITED | accessible-default-action | Maps one action to click; not native assistive-technology custom actions. |
| modifier:accessibilityElement | LIMITED | attribute.accessibilityElement, accessible-grouping | contain maps to role=group; combine/ignore semantics are not implemented. |
| modifier:accessibilityHeading | PASS (scoped) | attribute.accessibilityHeading | Only the linked contracts. |
| modifier:accessibilityHidden | PASS (scoped) | attribute.accessibilityHidden | Only the linked contracts. |
| modifier:accessibilityHint | PASS (scoped) | attribute.accessibilityHint | Only the linked contracts. |
| modifier:accessibilityIdentifier | PASS (scoped) | attribute.accessibilityIdentifier, mun.state-binding-identity | Only the linked contracts. |
| modifier:accessibilityLabel | PASS (scoped) | attribute.accessibilityLabel | Only the linked contracts. |
| modifier:accessibilitySortPriority | UNSUPPORTED |  | Data attribute only; does not change screen-reader traversal order. |
| modifier:accessibilityValue | PASS (scoped) | attribute.accessibilityValue | Only the linked contracts. |
| modifier:alert | PASS (scoped) | mun.swiftui-spellings | Only the linked contracts. |
| modifier:allowsHitTesting | PASS (scoped) | css.allowsHitTesting, hit-testing.zstack-layers | Only the linked contracts. |
| modifier:allowsTightening | UNSUPPORTED | text-fitting | Stores a CSS variable; no automatic tightening implementation. |
| modifier:animation | PASS (scoped) | motion.transaction-animation, motion.transform-animation | Only the linked contracts. |
| modifier:aspectRatio | PASS (scoped) | css.aspectRatio | Only the linked contracts. |
| modifier:background | PASS (scoped) | css.background, compiler.layers-and-defaults, layout.layer-alignment, mun.layer-closures | Only the linked contracts. |
| modifier:backgroundStyle | PASS (scoped) | css.backgroundStyle | Only the linked contracts. |
| modifier:baselineOffset | PASS (scoped) | css.baselineOffset | Only the linked contracts. |
| modifier:blendMode | PASS (scoped) | css.blendMode | Only the linked contracts. |
| modifier:blur | PASS (scoped) | css.blur, graphics.filter-chain | Only the linked contracts. |
| modifier:bold | PASS (scoped) | css.bold | Only the linked contracts. |
| modifier:border | PASS (scoped) | css.border | Only the linked contracts. |
| modifier:brightness | PASS (scoped) | css.brightness, graphics.filter-chain | Only the linked contracts. |
| modifier:buttonStyle | UNSUPPORTED | styles.buttons | CSS metadata only; no built-in style implementation. |
| modifier:className | PASS (scoped) | attribute.className | Only the linked contracts. |
| modifier:clipShape | PASS (scoped) | graphics.shapes-clipping | Only the linked contracts. |
| modifier:clipped | PASS (scoped) | css.clipped | Only the linked contracts. |
| modifier:colorInvert | PASS (scoped) | css.colorInvert | Only the linked contracts. |
| modifier:colorMultiply | UNSUPPORTED | effects.filters-gradient | Stores a CSS variable; no color multiplication implementation. |
| modifier:compositingGroup | PASS (scoped) | css.compositingGroup | Only the linked contracts. |
| modifier:contentTransition | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:continuousCorners | PASS (scoped) | graphics.shapes-clipping | Only the linked contracts. |
| modifier:contrast | PASS (scoped) | css.contrast | Only the linked contracts. |
| modifier:controlSize | UNSUPPORTED | styles.buttons | CSS metadata only; no built-in size theme consumes it. |
| modifier:cornerRadius | PASS (scoped) | css.cornerRadius | Only the linked contracts. |
| modifier:disabled | PASS (scoped) | disabled.native-button | Only the linked contracts. |
| modifier:draggable | PASS (scoped) | events.drag-drop | Only the linked contracts. |
| modifier:drawingGroup | LIMITED |  | CSS isolation/paint containment, not an offscreen rasterization contract. |
| modifier:dropDestination | PASS (scoped) | events.drag-drop | Only the linked contracts. |
| modifier:dynamicTypeSize | LIMITED | dynamic-text-presets | CSS variable hook; no OS Dynamic Type integration. |
| modifier:elementRef | PASS (scoped) | lifecycle.mount-dispose, lifecycle.stable-composed-refs | Only the linked contracts. |
| modifier:environment | PASS (scoped) | state.environment-propagation | Only the linked contracts. |
| modifier:fill | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:fixedSize | PASS (scoped) | text.wrapping-clamp | Only the linked contracts. |
| modifier:focusable | PASS (scoped) | events.focus-hover-tap-submit | Only the linked contracts. |
| modifier:font | PASS (scoped) | mun.state-binding-identity | Only the linked contracts. |
| modifier:fontDesign | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:fontSize | PASS (scoped) | css.fontSize | Only the linked contracts. |
| modifier:fontWeight | PASS (scoped) | css.fontWeight | Only the linked contracts. |
| modifier:fontWidth | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:foreground | PASS (scoped) | css.foreground | Only the linked contracts. |
| modifier:foregroundStyle | LIMITED | css.foregroundStyle, mun.state-binding-identity, effects.filters-gradient, mun.shapes-and-color | Primary CSS color only; secondary/tertiary are metadata and gradient text is not implemented. |
| modifier:frame | PASS (scoped) | layout.stacks, mun.shapes-and-color, hydration.browser-features | Only the linked contracts. |
| modifier:gap | PASS (scoped) | css.gap | Only the linked contracts. |
| modifier:grayscale | PASS (scoped) | css.grayscale | Only the linked contracts. |
| modifier:gridCellAnchor | PASS (scoped) | css.gridCellAnchor | Only the linked contracts. |
| modifier:gridCellColumns | PASS (scoped) | css.gridCellColumns, layout.grid | Only the linked contracts. |
| modifier:gridCellUnsizedAxes | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:gridColumnAlignment | PASS (scoped) | css.gridColumnAlignment | Only the linked contracts. |
| modifier:hidden | PASS (scoped) | css.hidden | Only the linked contracts. |
| modifier:hueRotation | PASS (scoped) | css.hueRotation | Only the linked contracts. |
| modifier:id | PASS (scoped) | identity.id | Only the linked contracts. |
| modifier:ignoresSafeArea | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:italic | PASS (scoped) | css.italic | Only the linked contracts. |
| modifier:kerning | PASS (scoped) | css.kerning | Only the linked contracts. |
| modifier:keyed | PASS (scoped) | identity.keyed | Only the linked contracts. |
| modifier:labelStyle | UNSUPPORTED | styles.content | CSS metadata only; no built-in style implementation. |
| modifier:layoutPriority | LIMITED | css.layoutPriority, layout.priority-scroll | Positive priority prevents flex shrink; no general numeric SwiftUI priority negotiation. |
| modifier:lineLimit | PASS (scoped) | text.wrapping-clamp | Only the linked contracts. |
| modifier:lineSpacing | PASS (scoped) | css.lineSpacing | Only the linked contracts. |
| modifier:listRowBackground | PASS (scoped) | css.listRowBackground, compiler.layers-and-defaults | Only the linked contracts. |
| modifier:listRowInsets | PASS (scoped) | css.listRowInsets | Only the linked contracts. |
| modifier:listRowSeparator | PASS (scoped) | css.listRowSeparator | Only the linked contracts. |
| modifier:listSectionSeparator | PASS (scoped) | css.listSectionSeparator | Only the linked contracts. |
| modifier:listStyle | UNSUPPORTED | styles.content | CSS metadata only; no built-in style implementation. |
| modifier:luminanceToAlpha | UNSUPPORTED | effects.filters-gradient | Uses grayscale, which does not convert luminance into alpha. |
| modifier:margin | PASS (scoped) | css.margin | Only the linked contracts. |
| modifier:mask | PASS (scoped) | graphics.shapes-clipping | Only the linked contracts. |
| modifier:minimumScaleFactor | UNSUPPORTED | text-fitting | Stores a CSS variable; no automatic font-fitting implementation. |
| modifier:modifier | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:monospaced | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:monospacedDigit | PASS (scoped) | css.monospacedDigit | Only the linked contracts. |
| modifier:multilineTextAlignment | PASS (scoped) | css.multilineTextAlignment | Only the linked contracts. |
| modifier:offset | PASS (scoped) | css.offset, layout.transforms, effects.inline-transforms, motion.transform-animation | Only the linked contracts. |
| modifier:onAppear | PASS (scoped) | lifecycle.mount-dispose, lifecycle.stable-composed-refs, mun.conditional-identity | Only the linked contracts. |
| modifier:onChange | PASS (scoped) | lifecycle.change-task | Only the linked contracts. |
| modifier:onDisappear | PASS (scoped) | lifecycle.mount-dispose, lifecycle.stable-composed-refs, mun.conditional-identity | Only the linked contracts. |
| modifier:onHover | PASS (scoped) | events.focus-hover-tap-submit, mun.gesture-closures | Only the linked contracts. |
| modifier:onLongPressGesture | PASS (scoped) | events.long-press, mun.gesture-closures | Only the linked contracts. |
| modifier:onSubmit | PASS (scoped) | events.focus-hover-tap-submit, mun.gesture-closures | Only the linked contracts. |
| modifier:onTapGesture | PASS (scoped) | mun.state-binding-identity, events.focus-hover-tap-submit, mun.gesture-closures | Only the linked contracts. |
| modifier:opacity | PASS (scoped) | css.opacity | Only the linked contracts. |
| modifier:overlay | PASS (scoped) | compiler.layers-and-defaults, layout.layer-alignment, layout.overlay-hit-testing, mun.layer-closures | Only the linked contracts. |
| modifier:padding | PASS (scoped) | layout.stacks, mun.swiftui-spellings | Only the linked contracts. |
| modifier:pickerStyle | UNSUPPORTED | styles.inputs | CSS metadata only; no built-in style implementation. |
| modifier:position | PASS (scoped) | layout.transforms | Only the linked contracts. |
| modifier:preferredColorScheme | PASS (scoped) | css.preferredColorScheme | Only the linked contracts. |
| modifier:progressViewStyle | UNSUPPORTED | styles.content | CSS metadata only; no built-in style implementation. |
| modifier:projectionEffect | PASS (scoped) | css.projectionEffect, effects.inline-transforms | Only the linked contracts. |
| modifier:resizable | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:rotation3DEffect | LIMITED | effects.inline-transforms | CSS perspective/rotate3d; anchorZ argument is not applied. |
| modifier:rotationEffect | PASS (scoped) | css.rotationEffect, layout.transforms, effects.inline-transforms, motion.transform-animation, mun.swiftui-spellings | Only the linked contracts. |
| modifier:safeAreaPadding | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:saturation | PASS (scoped) | css.saturation | Only the linked contracts. |
| modifier:scaleEffect | PASS (scoped) | css.scaleEffect, layout.transforms, effects.inline-transforms, motion.transform-animation, hydration.browser-features | Only the linked contracts. |
| modifier:scaledToFill | PASS (scoped) | css.scaledToFill | Only the linked contracts. |
| modifier:scaledToFit | PASS (scoped) | css.scaledToFit | Only the linked contracts. |
| modifier:scrollBounceBehavior | LIMITED | layout.priority-scroll | Overscroll CSS approximation; does not implement size-dependent native bounce. |
| modifier:scrollClipDisabled | PASS (scoped) | css.scrollClipDisabled | Only the linked contracts. |
| modifier:scrollDisabled | PASS (scoped) | css.scrollDisabled | Only the linked contracts. |
| modifier:scrollDismissesKeyboard | LIMITED | layout.priority-scroll | Blurs active element on scroll; no interactive keyboard dismissal. |
| modifier:scrollIndicators | PASS (scoped) | css.scrollIndicators | Only the linked contracts. |
| modifier:shadow | PASS (scoped) | css.shadow, compiler.layers-and-defaults | Only the linked contracts. |
| modifier:sheet | PASS (scoped) | mun.swiftui-spellings | Only the linked contracts. |
| modifier:strikethrough | PASS (scoped) | css.strikethrough | Only the linked contracts. |
| modifier:stroke | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:style | PASS (scoped) | css.style | Only the linked contracts. |
| modifier:symbolRenderingMode | UNSUPPORTED | styles.symbols | CSS metadata only; symbol rendering variants are not implemented. |
| modifier:symbolVariant | UNSUPPORTED |  | CSS metadata only; symbol variants are not implemented. |
| modifier:tag | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| modifier:task | PASS (scoped) | lifecycle.change-task | Only the linked contracts. |
| modifier:textCase | PASS (scoped) | css.textCase | Only the linked contracts. |
| modifier:textEditorStyle | UNSUPPORTED | styles.inputs | CSS metadata only; no built-in style implementation. |
| modifier:textFieldStyle | UNSUPPORTED | styles.inputs | CSS metadata only; no built-in style implementation. |
| modifier:tint | PASS (scoped) | css.tint | Only the linked contracts. |
| modifier:toggleStyle | UNSUPPORTED | styles.inputs | CSS metadata only; no built-in style implementation. |
| modifier:tracking | PASS (scoped) | css.tracking | Only the linked contracts. |
| modifier:transformEffect | PASS (scoped) | css.transformEffect, effects.inline-transforms | Only the linked contracts. |
| modifier:transition | PASS (scoped) | mun.transition-shorthand | Only the linked contracts. |
| modifier:truncationMode | LIMITED | text-truncation | Tail ellipsis approximation. Middle is not implemented; head uses RTL direction and is not reliable bidi truncation. |
| modifier:underline | PASS (scoped) | css.underline | Only the linked contracts. |
| modifier:withProps | PASS (scoped) | attribute.withProps | Only the linked contracts. |
| modifier:zIndex | PASS (scoped) | css.zIndex | Only the linked contracts. |
| View:Alert | PASS (scoped) | presentation.Alert | Only the linked contracts. |
| View:Audio | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| View:Box | PASS (scoped) | views.list-group-section | Only the linked contracts. |
| View:Button | PASS (scoped) | mun.state-binding-identity, disabled.native-button, mun.gesture-closures, mun.swiftui-spellings | Only the linked contracts. |
| View:Canvas | PASS (scoped) | graphics.canvas-svg | Only the linked contracts. |
| View:Capsule | LIMITED | graphics.shapes-clipping | A bare Shape in an HStack/VStack without a frame has no intrinsic size on web; give it a frame or use it as a layer. |
| View:Circle | LIMITED | graphics.shapes-clipping, mun.shapes-and-color | A bare Shape in an HStack/VStack without a frame has no intrinsic size on web; give it a frame or use it as a layer. |
| View:ContentEditable | PASS (scoped) | input.contenteditable | Only the linked contracts. |
| View:Divider | PASS (scoped) | views.list-group-section | Only the linked contracts. |
| View:Element | PASS (scoped) | events.focus-hover-tap-submit | Only the linked contracts. |
| View:FilePicker | PASS (scoped) | input.file-picker | Only the linked contracts. |
| View:FocusScope | PASS (scoped) | input.focus-scope | Only the linked contracts. |
| View:ForEach | PASS (scoped) | mun.state-binding-identity, mun.conditional-identity, mun.swiftui-spellings | Only the linked contracts. |
| View:GeometryReader | PASS (scoped) | layout.geometry-resize | Only the linked contracts. |
| View:Grid | PASS (scoped) | layout.grid | Only the linked contracts. |
| View:Group | PASS (scoped) | views.list-group-section | Only the linked contracts. |
| View:HStack | PASS (scoped) | layout.stacks | Only the linked contracts. |
| View:Icon | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| View:Image | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| View:Label | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| View:LazyGrid | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| View:LazyHStack | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| View:LazyVStack | PASS (scoped) | layout.lazy-scroll, lazy.resize-observer-quiet | Only the linked contracts. |
| View:Link | PASS (scoped) | views.link-navigation, mun.swiftui-spellings | Only the linked contracts. |
| View:List | PASS (scoped) | views.list-group-section, mun.swiftui-spellings | Only the linked contracts. |
| View:Menu | LIMITED | presentation.menu, controls.menu-keyboard, hydration.browser-features | Browser details disclosure with arrow/Home/End/Escape keyboard handling; not a native OS menu. |
| View:NavigationLink | LIMITED | views.link-navigation, controls.navigation-path | Renders an anchor; no native navigation stack destination semantics. |
| View:NavigationStack | LIMITED | views.link-navigation, controls.navigation-path | Renders a main container, no navigation path/back stack. |
| View:Path | PASS (scoped) | graphics.canvas-svg | Only the linked contracts. |
| View:Picker | PASS (scoped) | input.Picker, mun.swiftui-spellings | Only the linked contracts. |
| View:Popover | PASS (scoped) | presentation.Popover | Only the linked contracts. |
| View:ProgressView | PASS (scoped) | input.stepper-progress | Only the linked contracts. |
| View:RadioGroup | PASS (scoped) | input.RadioGroup, controls.radio-keyboard | Only the linked contracts. |
| View:Rectangle | LIMITED | graphics.shapes-clipping, mun.shapes-and-color | A bare Shape in an HStack/VStack without a frame has no intrinsic size on web; give it a frame or use it as a layer. |
| View:RoundedRectangle | LIMITED | graphics.shapes-clipping, mun.shapes-and-color | A bare Shape in an HStack/VStack without a frame has no intrinsic size on web; give it a frame or use it as a layer. |
| View:SafeArea | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| View:ScrollView | PASS (scoped) | layout.lazy-scroll | Only the linked contracts. |
| View:Section | PASS (scoped) | views.list-group-section | Only the linked contracts. |
| View:Sheet | PASS (scoped) | presentation.Sheet, presentation.sheet-focus-return | Only the linked contracts. |
| View:Slider | PASS (scoped) | input.slider, mun.swiftui-spellings | Only the linked contracts. |
| View:Spacer | PASS (scoped) | layout.stacks | Only the linked contracts. |
| View:Stepper | PASS (scoped) | input.stepper-progress, controls.stepper-range, mun.swiftui-spellings | Only the linked contracts. |
| View:Svg | PASS (scoped) | graphics.canvas-svg | Only the linked contracts. |
| View:Switch | PASS (scoped) | input.Switch | Only the linked contracts. |
| View:Text | PASS (scoped) | layout.stacks, text.wrapping-clamp | Only the linked contracts. |
| View:TextArea | PASS (scoped) | input.TextArea | Only the linked contracts. |
| View:TextEditor | PASS (scoped) | mun.state-binding-identity, mun.long-document-composition, input.TextEditor | Only the linked contracts. |
| View:TextField | PASS (scoped) | input.TextField, mun.gesture-closures | Only the linked contracts. |
| View:Toggle | PASS (scoped) | input.Toggle, mun.swiftui-spellings | Only the linked contracts. |
| View:VStack | PASS (scoped) | layout.stacks | Only the linked contracts. |
| View:Video | NOT RUN |  | No behavioral contract yet; exported API existence is not proof of support. |
| View:ZStack | LIMITED | layout.stacks, hit-testing.zstack-layers | An upper stack's empty area (for example VStack { Spacer(); Text }) is a hit target on web and blocks controls in a layer below it; allowsHitTesting(false) on the upper layer is the workaround. |
