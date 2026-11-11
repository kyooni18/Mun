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
        "version": 1, "sourceLanguage": "mun", "entry": "Min", "states": [{"name": "s", "initial": ""}],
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
                {"kind": "textField", "id": "field", "state": "s",
                 "layout": {"height": lit(36.0), "minWidth": 240, "maxWidth": "infinity"}},
                {"kind": "action", "id": "go", "label": "Go", "action": {"kind": "toggle-state", "state": "s"},
                 "layout": {"width": lit(60.0), "height": lit(36.0)}}
            ]},
            {"kind": "scroll", "id": "list", "axis": "vertical",
             "layout": {"minHeight": 160, "maxHeight": "infinity", "maxWidth": "infinity"},
             "children": [{"kind": "panel", "id": "tall", "layout": {"width": lit(900.0), "height": lit(2000.0)}}]}
        ]
    }));
    // width: padding 16 + field min 240 + spacing 8 + button 60 + padding 16
    // height: padding 16 + row 36 + spacing 10 + scroll min 160 + padding 16
    assert_eq!(r.minimum_window_size(), (340.0, 238.0));
    // At the minimum nothing is clipped: the field sits at its minWidth and
    // the scroll view at its minHeight, inside the window.
    let tree = r.build_accessibility_tree(340.0, 238.0).unwrap();
    assert_eq!(tree.node("field").unwrap().bounds.width, 240.0);
    let list = tree.node("list").unwrap().bounds;
    assert_eq!((list.height, list.y + list.height), (160.0, 222.0));
}

#[test]
fn fully_flexible_content_only_keeps_padding_and_fixed_parts() {
    let r = runtime(json!({
        "kind": "column", "id": "col",
        "layout": {"padding": 12, "maxWidth": "infinity", "maxHeight": "infinity"},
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
