// Shared native API catalog. Editors consume compiler metadata, never a fallback
// copy of compatibility constructor signatures.
import {
  nativeViewInitializerSymbols, nativeModifierSymbols, swiftUIApiManifest, swiftUIInitializerSymbols,
  type SwiftUIOverloadSpec, type SwiftUIViewSpec,
} from "@mun-ui/core/swiftui-manifest"
import { horizontalAlignments, verticalAlignments, overlayAlignments, paddingEdges } from './native-member-contract.js'

export function nativeLanguageCatalog() {
  return {
    implicitMembers: {
      HorizontalAlignment: horizontalAlignments, VerticalAlignment: verticalAlignments,
      Alignment: overlayAlignments, UnitPoint: overlayAlignments,
      'Edge.Set': Object.keys(paddingEdges), 'Axis.Set': ['horizontal', 'vertical'],
      CGFloat: ['infinity'],
    },
    views: Object.entries(swiftUIApiManifest.views).flatMap(([name, spec]) => {
      const initializers = nativeViewInitializerSymbols(name)
      return initializers ? [{ name, initializers, documentation: (spec.initializers as readonly SwiftUIOverloadSpec[]).filter(item => item.native).map(item => item.subset ?? item.contract).join("; ") }] : []
    }),
    modifiers: swiftUIApiManifest.modifiers.flatMap(spec => {
      const initializers = nativeModifierSymbols(spec.name)
      return initializers ? [{ name: spec.name, initializers }] : []
    }),
    values: swiftUIApiManifest.values.map(spec => ({
      name: spec.name,
      members: (spec.members as readonly SwiftUIOverloadSpec[]).filter(item => item.native),
    })),
  }
}

/**
 * Catalog for web modules (no `@main`): the compatibility contract the web
 * lowering accepts. Views map to their compat initializers; modifiers list every
 * name the compat graph accepts, with parameters where the SDK overload carries them.
 */
export function webLanguageCatalog() {
  const native = nativeLanguageCatalog()
  return {
    implicitMembers: native.implicitMembers,
    views: Object.entries(swiftUIApiManifest.views as Readonly<Record<string, SwiftUIViewSpec>>).flatMap(([name, spec]) => {
      const initializers = swiftUIInitializerSymbols(name)
      return initializers ? [{ name, initializers, documentation: spec.initializers.filter(item => item.web !== "unsupported").map(item => item.subset ?? item.contract).join("; ") }] : []
    }),
    modifiers: swiftUIApiManifest.modifiers.flatMap(spec => {
      if (!spec.compat) return []
      const accepted = new Set(spec.compat.signatures)
      const initializers = (spec.signatures as readonly SwiftUIOverloadSpec[])
        .filter(item => accepted.has(item.signature) && item.parameters)
        .map((item, index) => ({ kind: "initializer" as const, index, signature: item.signature, parameters: item.parameters ?? [] }))
      return [{ name: spec.name, initializers, ...(spec.compat.note ? { documentation: spec.compat.note } : {}) }]
    }),
    values: swiftUIApiManifest.values.map(spec => ({
      name: spec.name,
      members: (spec.members as readonly SwiftUIOverloadSpec[]).filter(item => item.web !== "unsupported"),
    })),
  }
}
