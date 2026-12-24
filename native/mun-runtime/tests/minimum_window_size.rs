//! The minimum window size is derived from the layout: authored minimums,
//! fixed frames, spacing and padding count; flexible space, ScrollView content
//! and Text width do not.
use mun_runtime::Runtime;
use serde_json::json;

fn lit(v: f32) -> serde_json::Value {
    json!({"kind": "literal", "value": v})
}

fn runtime(child: serde_json::Value) -> Runtime {
    let program = json!({
        "version": 1, "sourceLanguage": "mun", "entry": "Min", "states": [{"name": "s", "initial": "a long value that is wider than any minimum width in these tests"}],
        "root": {"kind": "window", "id": "w", "title": "Min", "child": child}
    });
    Runtime::from_json(&program.to_string()).unwrap()
}

#[test]
fn minimum_window_size_sums_mins_fixed_frames_spacing_and_padding() {
    let r = runtime(json!({
        "kind": "column", "id": "col",
        "layout": {"alignment": "leading", "spacing": 10, "padding": 16,
                   "maxWidth": "infinity", "maxHeight": "infinity"},
        "children": [
            {"kind": "row", "id": "row", "layout": {"spacing": 8}, "children": [
                // As compiled: padding and frame wrap the (itself flexible) field,
                // whose long content must not hold the row wider than the minWidth.
                {"kind": "overlay", "id": "padded", "layout": {"padding": 6}, "children": [
                    {"kind": "overlay", "id": "field", "layout": {"minWidth": 240, "maxWidth": "infinity"}, "children": [
                        {"kind": "textField", "id": "input", "state": "s",
                         "layout": {"height": lit(36.0), "maxWidth": "infinity"}}
                    ]}
                ]},
                {"kind": "action", "id": "go", "label": "Go", "action": {"kind": "toggle-state", "state": "s"},
                 "layout": {"width": lit(60.0), "height": lit(36.0)}}
            ]},
            {"kind": "scroll", "id": "list", "axis": "vertical",
             "layout": {"minHeight": 160, "maxHeight": "infinity", "maxWidth": "infinity"},
             "children": [{"kind": "panel", "id": "tall", "layout": {"width": lit(900.0), "height": lit(2000.0)}}]}
        ]
    }));
    // width: padding 16 + field (min 240 + padding 12) + spacing 8 + button 60 + padding 16
    // height: padding 16 + row (36 + padding 12) + spacing 10 + scroll min 160 + padding 16
    assert_eq!(r.minimum_window_size(), (352.0, 250.0));
    // At the minimum nothing is clipped: the field sits at its minWidth, the
    // button ends at the padding and the scroll view keeps its minHeight.
    let tree = r.build_accessibility_tree(352.0, 250.0).unwrap();
    assert_eq!(tree.node("field").unwrap().bounds.width, 240.0);
    let go = tree.node("go").unwrap().bounds;
    assert_eq!(go.x + go.width, 336.0);
    let list = tree.node("list").unwrap().bounds;
    assert_eq!((list.height, list.y + list.height), (160.0, 234.0));
}

#[test]
fn fully_flexible_content_only_keeps_padding_and_fixed_parts() {
    let r = runtime(json!({
        "kind": "column", "id": "col",
        "layout": {"spacing": 0, "padding": 12, "maxWidth": "infinity", "maxHeight": "infinity"},
        "children": [
            {"kind": "text", "id": "label", "value": {"kind": "literal", "value": "a long wrapping sentence"}},
            {"kind": "panel", "id": "fill", "layout": {"maxWidth": "infinity", "maxHeight": "infinity"}},
            {"kind": "action", "id": "ok", "label": "OK", "action": {"kind": "toggle-state", "state": "s"},
             "layout": {"width": lit(50.0), "height": lit(20.0)}}
        ]
    }));
    let (width, height) = r.minimum_window_size();
    // Only the fixed button and the padding hold the width; Text gives up
    // width, the flexible panel gives up both axes.
    assert_eq!(width, 74.0);
    let line = r
        .build_accessibility_tree(800.0, 600.0)
        .unwrap()
        .node("label")
        .unwrap()
        .bounds
        .height;
    assert_eq!(height, (24.0 + line + 20.0).ceil());
}
