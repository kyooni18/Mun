//! `.font`, `.bold`, `.lineLimit` and `.multilineTextAlignment` reach layout
//! measurement and the retained scene as renderer-neutral typography.

use mun_runtime::{Runtime, ir::UiTextAlignment};

fn program(font: &str) -> String {
    format!(
        r##"{{"version":1,"sourceLanguage":"mun","entry":"Type","states":[],
  "root":{{"kind":"window","id":"window","title":"Type","child":{{"kind":"column","id":"column","children":[
    {{"kind":"text","id":"plain","value":{{"kind":"literal","value":"Plain"}}}},
    {{"kind":"text","id":"styled","value":{{"kind":"literal","value":"Styled"}},"font":{font}}}
  ]}}}}}}"##
    )
}

#[test]
fn styled_text_reaches_the_scene_with_its_metrics() {
    let runtime = Runtime::from_json(&program(
        r#"{"size":34,"weight":700,"italic":true,"design":"monospaced","lineLimit":2,"alignment":"center"}"#,
    ))
    .expect("valid program");
    let scene = runtime.build_scene(400.0, 300.0).expect("scene");
    let plain = scene.texts.iter().find(|text| text.id == "plain").unwrap();
    let styled = scene.texts.iter().find(|text| text.id == "styled").unwrap();
    assert_eq!(plain.font_size, 24.0);
    assert_eq!(plain.style, Default::default());
    assert_eq!(styled.font_size, 34.0);
    assert_eq!(styled.style.weight, 700);
    assert!(styled.style.italic);
    assert_eq!(
        styled.style.design,
        mun_runtime::ir::UiFontDesign::Monospaced
    );
    assert_eq!(styled.style.line_limit, Some(2));
    assert_eq!(styled.style.alignment, UiTextAlignment::Center);
}

#[test]
fn font_size_scales_measured_height() {
    let small = Runtime::from_json(&program(r#"{"size":12}"#)).expect("valid program");
    let large = Runtime::from_json(&program(r#"{"size":48}"#)).expect("valid program");
    let height = |runtime: &Runtime| {
        runtime
            .build_frame(400.0, 300.0)
            .expect("frame")
            .accessibility
            .nodes
            .iter()
            .find(|node| node.id == "styled")
            .map(|node| node.bounds.height)
            .expect("styled text bounds")
    };
    assert!(
        height(&large) > height(&small) * 2.0,
        "48pt text is far taller than 12pt text"
    );
}

#[test]
fn unknown_typography_fields_are_rejected() {
    assert!(Runtime::from_json(&program(r#"{"size":12,"kerning":2}"#)).is_err());
    assert!(Runtime::from_json(&program(r#"{"weight":1000}"#)).is_err());
}
